import { normalizePath, type TFolder } from 'obsidian';

import type { FolderLifecycleState, FolderMetadata } from '../../models/FolderState';
import type { OperationResult } from '../../models/OperationResult';
import { completed } from '../../models/OperationResult';
import type { FolderPasswordKind } from '../../models/PasswordManagement';
import { sanitizePasswordLabel } from '../../models/PasswordManagement';
import { isAbortError } from '../../utils/abort';
import type { AutoLockManager } from '../AutoLockManager';
import type { FolderProcessingOptions, BatchProcessor } from '../BatchProcessor';
import type { EncryptionService, KeyDerivationCache } from '../EncryptionService';
import type { EncryptedFileFormat } from '../files/EncryptedFileFormat';
import type { FileService } from '../FileService';
import type { FolderReadme } from '../folders/FolderReadme';
import type { FolderRegistry } from '../folders/FolderRegistry';
import type { FolderSession } from '../folders/FolderSession';
import type { FolderStatusService } from '../folders/FolderStatusService';
import type { FolderService, CreateEncryptedFolderPasswordOptions, FolderLockVia } from '../FolderService';
import type { MetadataManager } from '../MetadataManager';
import type { FolderPasswordService } from '../passwords/FolderPasswordService';
import { bucketCount, type TelemetrySink } from '../TelemetryService';
export class FolderLifecycle {
  constructor(
    private facade: Pick<
      FolderService,
      | 'debug'
      | 'isInsideEncryptedFolder'
      | 'getMasterRecord'
      | 'recordActivityForPath'
      | 'generateRecoveryKey'
      | 'encryptFolderContents'
      | 'decryptFolderContents'
      | 'encryptFile'
      | 'invalidateEncryptedParentCache'
      | 'isUnlocked'
      | 'isTransitioning'
    >,
    private session: FolderSession,
    private registry: FolderRegistry,
    private status: FolderStatusService,
    private readme: FolderReadme,
    private passwords: FolderPasswordService,
    private metadataManager: MetadataManager,
    private batchProcessor: BatchProcessor,
    private autoLockManager: AutoLockManager,
    private format: EncryptedFileFormat,
    private encryptionService: EncryptionService,
    private fileService: FileService,
    private telemetry: TelemetrySink | undefined,
    private META_FILE_NAME: string,
  ) {}
  async reconcileFolderState(folder: TFolder): Promise<void> {
    if (this.facade.isTransitioning(folder)) return;
    let metadata;
    try {
      metadata = await this.metadataManager.readMetadata(folder);
    } catch (error: unknown) {
      // Event-path caller; corrupt metadata cannot be reconciled. Log and
      // leave the folder locked rather than throwing into an unhandled
      // rejection or treating it as unencrypted.
      this.status.markError(folder);
      this.facade.debug('reconcile skipped: unreadable metadata', { folder: folder.path, error: String(error) });
      return;
    }
    if (!metadata || this.facade.isTransitioning(folder)) {
      return;
    }

    const finish = this.session.beginTransition(folder, true);
    try {
      await this.reconcileInterrupted(folder, metadata);
    } finally {
      finish();
    }
  }
  private async reconcileInterrupted(folder: TFolder, metadata: FolderMetadata) {
    if (metadata.state === 'locking') {
      const readmePath = this.readme.getReadmePath(folder.path);
      if (!this.fileService.exists(readmePath)) {
        await this.fileService.writeBinary(
          readmePath,
          new TextEncoder().encode(this.readme.buildReadmeContent(folder)).buffer,
        );
      }
      await this.metadataManager.transitionMetadataState(folder, metadata, 'locked');
      return;
    }

    if (metadata.state === 'unlocking') {
      const lockedFiles = this.batchProcessor.countLockedFiles(folder);
      const nextState: FolderLifecycleState = lockedFiles === 0 ? 'unlocked' : 'locked';
      await this.metadataManager.transitionMetadataState(folder, metadata, nextState);
    }
  }

  async createEncryptedFolder(
    folder: TFolder,
    password: string,
    lockImmediately = false,
    options?: FolderProcessingOptions,
    passwordOptions?: CreateEncryptedFolderPasswordOptions,
  ): Promise<string> {
    if (this.registry.isEncryptedFolder(folder)) throw new Error('Folder is already encrypted.');
    if (this.facade.isInsideEncryptedFolder(folder)) {
      throw new Error('Nested encryption is not allowed. A parent folder is already encrypted.');
    }

    const finish = this.session.beginTransition(folder);
    try {
      const kind: FolderPasswordKind = passwordOptions?.kind ?? 'custom';
      const label = kind === 'custom' ? sanitizePasswordLabel(passwordOptions?.label) : undefined;
      let masterRecoveryKey: string | undefined;
      if (kind === 'master') {
        const record = this.facade.getMasterRecord();
        if (!record) {
          throw new Error('Master password is not set up. Set it up in settings first.');
        }
        if (!passwordOptions?.masterRecoveryKey) {
          throw new Error('Master recovery key material is required to encrypt with the master password.');
        }
        masterRecoveryKey = passwordOptions.masterRecoveryKey;
      }

      const recoveryKey = kind === 'master' ? masterRecoveryKey : this.facade.generateRecoveryKey();
      if (recoveryKey === undefined) {
        throw new Error('Master recovery key material is required to encrypt with the master password.');
      }
      const tempExportableKey = await this.encryptionService.generateMasterKey(true);
      const masterKeyRaw = await this.encryptionService.exportKey(tempExportableKey);
      const masterKey = await this.encryptionService.importKey(masterKeyRaw, false);

      const salt = this.encryptionService.generateSalt();
      // Single PBKDF2 execution split into wrapping + MAC keys (previously two).
      const { encryptionKey: derivedKey, hmacKey } = await this.encryptionService.deriveSecretKeys(password, salt);
      const wrappedResult = await this.encryptionService.encryptWithKey(masterKeyRaw, derivedKey);

      const recoverySalt = this.encryptionService.generateSalt();
      const { encryptionKey: recoveryDerivedKey, hmacKey: recoveryHmacKey } =
        await this.encryptionService.deriveSecretKeys(recoveryKey, recoverySalt);
      const recoveryWrappedResult = await this.encryptionService.encryptWithKey(masterKeyRaw, recoveryDerivedKey);

      const testPhrase = 'OBSIDIAN_ENCRYPTED_VERIFICATION';
      const encoder = new TextEncoder();
      const testResult = await this.encryptionService.encryptWithKey(encoder.encode(testPhrase).buffer, masterKey);
      const combinedToken = this.format.combineBuffers(testResult.iv, testResult.ciphertext);

      let metadata: FolderMetadata = {
        version: 2,
        schemaVersion: 3,
        id: window.crypto.randomUUID(),
        encryptionMethod: 'AES-256-GCM',
        kdfMethod: 'PBKDF2-SHA256',
        salt: this.metadataManager.arrayBufferToBase64(salt),
        iterations: 600000,
        lockFile: this.META_FILE_NAME,
        testToken: this.metadataManager.arrayBufferToBase64(combinedToken),
        wrappedMasterKey: this.metadataManager.arrayBufferToBase64(wrappedResult.ciphertext),
        masterKeyIV: this.metadataManager.arrayBufferToBase64(wrappedResult.iv),
        recoverySalt: this.metadataManager.arrayBufferToBase64(recoverySalt),
        wrappedMasterKeyRecovery: this.metadataManager.arrayBufferToBase64(recoveryWrappedResult.ciphertext),
        recoveryIV: this.metadataManager.arrayBufferToBase64(recoveryWrappedResult.iv),
        passwordKind: kind,
        passwordLabel: label,
        state: lockImmediately ? 'locking' : 'unlocked',
        lastTransitionAt: Date.now(),
      };

      // Master folders additionally wrap the folder key with the shared master
      // recovery key so one recovery key opens every master folder.
      if (kind === 'master') {
        const record = this.facade.getMasterRecord();
        if (!record) {
          throw new Error('Master password is not set up. Set it up in settings first.');
        }
        const masterRecoverySalt = new Uint8Array(this.metadataManager.base64ToArrayBuffer(record.recoverySalt));
        const { encryptionKey: sharedKey, hmacKey: sharedHmac } = await this.encryptionService.deriveSecretKeys(
          recoveryKey,
          masterRecoverySalt,
        );
        const sharedWrapped = await this.encryptionService.encryptWithKey(masterKeyRaw, sharedKey);
        metadata.wrappedMasterKeyMasterRecovery = this.metadataManager.arrayBufferToBase64(sharedWrapped.ciphertext);
        metadata.masterRecoveryIV = this.metadataManager.arrayBufferToBase64(sharedWrapped.iv);
        metadata.masterRecoveryMac = await this.metadataManager.computeMetadataMacWithKey(metadata, sharedHmac);
      }

      metadata.mac = await this.metadataManager.computeMetadataMacWithKey(metadata, hmacKey);
      metadata.recoveryMac = await this.metadataManager.computeMetadataMacWithKey(metadata, recoveryHmacKey);

      await this.metadataManager.writeMetadata(folder.path, metadata);

      if (lockImmediately) {
        try {
          const encryptedCount = await this.facade.encryptFolderContents(folder, masterKey, options);
          metadata = {
            ...metadata,
            expectedLockedFiles: encryptedCount,
          };
          await this.fileService.writeBinary(
            this.readme.getReadmePath(folder.path),
            new TextEncoder().encode(this.readme.buildReadmeContent(folder)).buffer,
          );
          metadata = await this.metadataManager.transitionMetadataState(folder, metadata, 'locked');
        } catch (error: unknown) {
          if (metadata) await this.metadataManager.transitionMetadataState(folder, metadata, 'error', String(error));
          throw error instanceof Error ? error : new Error(String(error));
        }
      } else {
        this.session.unlock(normalizePath(folder.path), masterKey);
        this.facade.recordActivityForPath(folder.path);
        metadata = await this.metadataManager.transitionMetadataState(folder, metadata, 'unlocked');
      }
      this.registry.encryptedFolders.add(normalizePath(folder.path));
      this.status.invalidate(folder.path);
      this.facade.invalidateEncryptedParentCache();
      this.facade.debug('encrypted folder created', { folder: folder.path, state: metadata.state });
      this.telemetry?.trackEvent('folder_encrypted', {
        lock_immediately: lockImmediately,
        password_kind: kind,
        file_count_bucket:
          lockImmediately && typeof metadata.expectedLockedFiles === 'number'
            ? bucketCount(metadata.expectedLockedFiles)
            : 'pending',
      });
      return recoveryKey;
    } finally {
      finish();
    }
  }

  /**
   * Computes and attaches a missing metadata MAC after the secret has been
   * proven valid (wrapped-key + testToken decrypt succeeded). Migrates
   * legacy MAC-less metadata forward without locking out existing users.
   */
  private async migrateMissingMac(
    metadata: FolderMetadata,
    hmacKey: CryptoKey,
    isRecovery: boolean,
  ): Promise<FolderMetadata> {
    const needsPasswordMac = !isRecovery && !metadata.mac;
    const needsRecoveryMac = isRecovery && !metadata.recoveryMac;
    if (!needsPasswordMac && !needsRecoveryMac) {
      return metadata;
    }
    try {
      const mac = await this.metadataManager.computeMetadataMacWithKey(metadata, hmacKey);
      const migrated = isRecovery ? { ...metadata, recoveryMac: mac } : { ...metadata, mac };
      this.facade.debug('migrated missing metadata MAC', { isRecovery });
      return migrated;
    } catch (error: unknown) {
      this.facade.debug('MAC migration skipped', { error: String(error) });
      return metadata;
    }
  }

  async run(
    folder: TFolder,
    secret: string,
    mode: 'password' | 'auto' | 'recovery' | 'reprocess' | 'reprocess-recovery',
    options?: FolderProcessingOptions,
    derivationCache?: KeyDerivationCache,
  ): Promise<OperationResult> {
    const reprocess = mode === 'reprocess' || mode === 'reprocess-recovery';
    const isRecovery = mode === 'recovery' || mode === 'reprocess-recovery';
    if (this.session.isTransitioning(folder) || this.session.has(normalizePath(folder.path)))
      return { kind: 'conflict' };
    if (options?.signal?.aborted) return { kind: 'cancelled' };
    const finish = this.session.beginTransition(folder, reprocess);
    let metadata: FolderMetadata | null = null;
    let failure: OperationResult['kind'] = 'metadata-unavailable';
    let unavailable = false;
    try {
      metadata = await this.metadataManager.readMetadata(folder);
      if (!metadata) {
        unavailable = true;
        return { kind: 'metadata-unavailable' };
      }
      failure = 'failed';
      if (metadata.state === 'locking' || metadata.state === 'unlocking') {
        await this.reconcileInterrupted(folder, metadata);
        metadata = null;
        failure = 'metadata-unavailable';
        metadata = await this.metadataManager.readMetadata(folder);
        failure = 'failed';
      }
      if (!metadata) {
        unavailable = true;
        return { kind: 'metadata-unavailable' };
      }
      const plaintextFiles = reprocess ? this.batchProcessor.collectPlaintextFiles(folder) : [];
      if (reprocess && !plaintextFiles.length) return { kind: 'complete' };
      const lockedFiles = this.batchProcessor.countLockedFiles(folder);
      const expectedLockedFiles = metadata.expectedLockedFiles;
      if (typeof expectedLockedFiles === 'number' && expectedLockedFiles > 0 && lockedFiles < expectedLockedFiles) {
        failure = 'sync-incomplete';
        throw new Error(
          `Encrypted files are still syncing (${lockedFiles}/${expectedLockedFiles}). Please wait and try again.`,
        );
      }

      let masterKey: CryptoKey;
      let hmacKey: CryptoKey | undefined;
      let shared = false;
      try {
        ({ masterKey, hmacKey } = await this.passwords.getMasterKeyFromSecret(
          metadata,
          secret,
          isRecovery,
          derivationCache,
        ));
      } catch (error) {
        if (!(error instanceof Error && error.message.startsWith('Authentication failed'))) throw error;
        if (
          mode !== 'auto' ||
          metadata.passwordKind !== 'master' ||
          !metadata.wrappedMasterKeyMasterRecovery ||
          !metadata.masterRecoveryIV
        ) {
          failure = 'incorrect-credentials';
          throw error;
        }
        const record = this.facade.getMasterRecord();
        if (!record) return { kind: 'metadata-unavailable' };
        const salt = new Uint8Array(this.metadataManager.base64ToArrayBuffer(record.recoverySalt));
        const { encryptionKey } = derivationCache
          ? await derivationCache.deriveSecretKeys(secret, salt)
          : await this.encryptionService.deriveSecretKeys(secret, salt);
        const wrappedMK = new Uint8Array(
          this.metadataManager.base64ToArrayBuffer(metadata.wrappedMasterKeyMasterRecovery),
        );
        const mkIV = new Uint8Array(this.metadataManager.base64ToArrayBuffer(metadata.masterRecoveryIV));

        let raw: ArrayBuffer;
        try {
          raw = await this.encryptionService.decryptWithKey(wrappedMK, encryptionKey, mkIV);
        } catch {
          failure = 'incorrect-credentials';
          throw error;
        }
        masterKey = await this.encryptionService.importKey(raw, false);

        shared = true;
      }
      if (options?.signal?.aborted) return { kind: 'cancelled' };
      if (reprocess) {
        const results = await this.batchProcessor.processFilesWithLimits(
          folder,
          'encrypt',
          plaintextFiles,
          options,
          async (file) => {
            const currentFile = this.fileService.getFile(file.path);
            if (!currentFile) {
              return false;
            }

            return await this.facade.encryptFile(currentFile, masterKey);
          },
        );

        if (!this.fileService.exists(this.readme.getReadmePath(folder.path))) {
          await this.fileService.writeBinary(
            this.readme.getReadmePath(folder.path),
            new TextEncoder().encode(this.readme.buildReadmeContent(folder)).buffer,
          );
        }

        await this.metadataManager.writeMetadata(folder.path, {
          ...metadata,
          expectedLockedFiles: this.batchProcessor.countLockedFiles(folder),
          state: 'locked',
          lastTransitionAt: Date.now(),
          lastError: undefined,
        });

        this.facade.debug('locked folder reprocessed', { folder: folder.path, encryptedAny: results.some(Boolean) });

        const remaining = this.batchProcessor.collectPlaintextFiles(folder).length;
        return remaining ? { kind: 'partial', remaining } : { kind: 'complete' };
      }
      metadata = await this.metadataManager.transitionMetadataState(folder, metadata, 'unlocking');

      const decryptErrors = await this.facade.decryptFolderContents(folder, masterKey, options);

      const readmeFile = this.fileService.getFile(this.readme.getReadmePath(folder.path));
      if (readmeFile) {
        await this.fileService.deleteFile(readmeFile);
      }

      this.session.unlock(normalizePath(folder.path), masterKey);
      this.facade.recordActivityForPath(folder.path);
      if (hmacKey) metadata = await this.migrateMissingMac(metadata, hmacKey, isRecovery);
      // Partial failures leave restorable files behind as .locked; record
      // them on the unlocked state instead of silently reporting success.
      const partialError =
        decryptErrors.length > 0
          ? `Partial decrypt: ${decryptErrors.length} file(s) could not be restored and remain locked: ${decryptErrors
              .map((e) => e.path)
              .join(', ')}`
          : undefined;
      await this.metadataManager.transitionMetadataState(folder, metadata, 'unlocked', partialError);
      this.facade.debug('folder unlocked', { folder: folder.path, isRecovery });
      this.telemetry?.trackEvent('folder_unlocked', {
        via: shared ? 'master_recovery_auto' : isRecovery ? 'recovery' : 'password',
        success: true,
      });

      return decryptErrors.length ? { kind: 'partial', remaining: decryptErrors.length } : { kind: 'complete' };
    } catch (error) {
      unavailable = failure === 'metadata-unavailable';
      if (metadata)
        await this.metadataManager
          .transitionMetadataState(folder, metadata, 'error', String(error))
          .catch(() => this.facade.debug('Failed to record operation error'));
      if (!reprocess)
        this.telemetry?.trackEvent('folder_unlocked', { via: isRecovery ? 'recovery' : 'password', success: false });
      return { kind: isAbortError(error) || options?.signal?.aborted ? 'cancelled' : failure };
    } finally {
      finish();
      if (unavailable && this.registry.isEncryptedFolder(folder)) this.status.markError(folder);
    }
  }
  async lockFolder(folder: TFolder, options?: FolderProcessingOptions, via: FolderLockVia = 'manual'): Promise<void> {
    const folderKey = normalizePath(folder.path);
    const key = this.session.keyForLock(folderKey);
    if (!key) {
      return;
    }

    const finish = this.session.beginTransition(folder);
    let metadata: FolderMetadata | null = null;
    try {
      metadata = await this.metadataManager.readMetadata(folder);
      if (!metadata) {
        throw new Error('Cannot lock folder without metadata.');
      }

      metadata = await this.metadataManager.transitionMetadataState(folder, metadata, 'locking');
      const encryptedCount = await this.facade.encryptFolderContents(folder, key, options);
      metadata = {
        ...metadata,
        expectedLockedFiles: encryptedCount,
      };
      await this.fileService.writeBinary(
        this.readme.getReadmePath(folder.path),
        new TextEncoder().encode(this.readme.buildReadmeContent(folder)).buffer,
      );
      this.session.forget(normalizePath(folder.path));
      this.autoLockManager.removePath(normalizePath(folder.path));
      await this.metadataManager.transitionMetadataState(folder, metadata, 'locked');
      this.facade.debug('folder locked', { folder: folder.path });
      this.telemetry?.trackEvent('folder_locked', {
        via,
        file_count_bucket: bucketCount(encryptedCount),
      });
    } catch (error: unknown) {
      if (metadata) await this.metadataManager.transitionMetadataState(folder, metadata, 'error', String(error));
      throw error instanceof Error ? error : new Error(String(error));
    } finally {
      finish();
    }
  }

  async removeEncryption(folder: TFolder, password?: string, isRecovery = false): Promise<boolean> {
    if (!this.facade.isUnlocked(folder)) {
      if (!password) {
        throw new Error('Password is required to decrypt and remove encryption.');
      }

      const result = await this.run(folder, password, isRecovery ? 'recovery' : 'password');
      if (result.kind === 'incorrect-credentials') return false;
      if (!completed(result))
        throw new Error('Cannot restore folder. Check metadata and sync before removing encryption.');
    }
    const finish = this.session.beginTransition(folder);
    try {
      const remainingLocked = this.batchProcessor.countLockedFiles(folder);
      if (remainingLocked > 0) {
        throw new Error(
          `Cannot remove encryption while ${remainingLocked} encrypted file(s) remain. Restore or repair them, then try again.`,
        );
      }

      const metaFile = this.fileService.getFile(this.metadataManager.getMetaPath(folder.path));
      if (metaFile) {
        await this.fileService.deleteFile(metaFile);
      }

      const readmeFile = this.fileService.getFile(this.readme.getReadmePath(folder.path));
      if (readmeFile) {
        await this.fileService.deleteFile(readmeFile);
      }

      this.session.forget(normalizePath(folder.path));
      this.autoLockManager.removePath(normalizePath(folder.path));
      this.registry.encryptedFolders.delete(normalizePath(folder.path));
      this.status.invalidate(folder.path);
      this.facade.invalidateEncryptedParentCache();
      this.telemetry?.trackEvent('encryption_removed', {});

      return true;
    } finally {
      finish();
    }
  }
}
