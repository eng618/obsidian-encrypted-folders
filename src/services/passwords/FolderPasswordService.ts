import { TFolder } from 'obsidian';

import type { FolderMetadata } from '../../models/FolderState';
import type { FolderPasswordKind } from '../../models/PasswordManagement';
import {
  MASTER_KDF_ITERATIONS,
  sanitizePasswordLabel,
  validateCustomPasswordLabel,
} from '../../models/PasswordManagement';
import type { EncryptionService, KeyDerivationCache } from '../EncryptionService';
import type { FileService } from '../FileService';
import type { FolderPasswordSummary } from '../FolderService';
import type { MetadataManager } from '../MetadataManager';
import { type TelemetrySink } from '../TelemetryService';
import type { MasterPasswordService } from './MasterPasswordService';

export class FolderPasswordService {
  constructor(
    private encryptionService: EncryptionService,
    private metadataManager: MetadataManager,
    private telemetry: TelemetrySink | undefined,
    private fileService: FileService,
    private debug: (message: string, data?: unknown) => void,
    private master: MasterPasswordService,
    private paths: () => ReadonlySet<string>,
    private isUnlocked: (folder: TFolder) => boolean,
  ) {}
  hasPreviousPasswordWrap(metadata: FolderMetadata): boolean {
    return (
      typeof metadata.previousSalt === 'string' &&
      metadata.previousSalt.length > 0 &&
      typeof metadata.previousWrappedMasterKey === 'string' &&
      metadata.previousWrappedMasterKey.length > 0 &&
      typeof metadata.previousMasterKeyIV === 'string' &&
      metadata.previousMasterKeyIV.length > 0
    );
  }

  /** View the stored previous wrap as the current slot, with no further fallback. */
  private metadataWithPreviousWrap(metadata: FolderMetadata): FolderMetadata {
    return {
      ...metadata,
      salt: metadata.previousSalt ?? metadata.salt,
      iterations: metadata.previousIterations ?? metadata.iterations,
      wrappedMasterKey: metadata.previousWrappedMasterKey ?? metadata.wrappedMasterKey,
      masterKeyIV: metadata.previousMasterKeyIV ?? metadata.masterKeyIV,
      mac: metadata.previousMac,
      previousSalt: undefined,
      previousIterations: undefined,
      previousWrappedMasterKey: undefined,
      previousMasterKeyIV: undefined,
      previousMac: undefined,
    };
  }

  getFolderPasswordKind(metadata: FolderMetadata | null | undefined): FolderPasswordKind {
    return metadata?.passwordKind === 'master' ? 'master' : 'custom';
  }

  /** Public metadata read for UI flows (badges, kind checks). Fails closed. */
  async readFolderMetadata(folder: TFolder): Promise<FolderMetadata | null> {
    try {
      return await this.metadataManager.readMetadata(folder);
    } catch (error: unknown) {
      this.debug('readFolderMetadata failed', { folder: folder.path, error: String(error) });
      return null;
    }
  }

  /**
   * Verifies a secret against a folder without changing lock state.
   * Tries the password slot, then (for master folders) the shared
   * master-recovery slot, then the per-folder recovery slot.
   */
  async verifyFolderSecret(folder: TFolder, secret: string): Promise<boolean> {
    const metadata = await this.readFolderMetadata(folder);
    if (!metadata) {
      return false;
    }
    try {
      await this.getMasterKeyFromSecret(metadata, secret, false);
      return true;
    } catch {
      // Fall through to recovery slots.
    }
    if (this.getFolderPasswordKind(metadata) === 'master' && metadata.wrappedMasterKeyMasterRecovery) {
      try {
        await this.unwrapWithMasterRecovery(metadata, secret);
        return true;
      } catch {
        // Fall through to the per-folder recovery slot.
      }
    }
    try {
      await this.getMasterKeyFromSecret(metadata, secret, true);
      return true;
    } catch {
      return false;
    }
  }

  async listFolderPasswordKinds(): Promise<FolderPasswordSummary[]> {
    const summaries: FolderPasswordSummary[] = [];
    for (const path of Array.from(this.paths())) {
      const folder = this.fileService.getAbstractFileByPath(path);
      if (!(folder instanceof TFolder)) {
        continue;
      }
      let metadata: FolderMetadata | null = null;
      try {
        metadata = await this.metadataManager.readMetadata(folder);
      } catch {
        continue;
      }
      if (!metadata) {
        continue;
      }
      summaries.push({
        path,
        kind: this.getFolderPasswordKind(metadata),
        label: sanitizePasswordLabel(metadata.passwordLabel),
      });
    }
    summaries.sort((a, b) => a.path.localeCompare(b.path));
    return summaries;
  }

  // ---------------------------------------------------------------------------
  // Phase 2: convert / change / relabel
  // ---------------------------------------------------------------------------

  /**
   * Re-wraps an already-unwrapped folder key under a fresh password +
   * recovery pair and stamps kind/label. Shared master-recovery slots are
   * attached separately by the caller when needed.
   */
  private async rewrapFolderKeyWithPassword(
    metadata: FolderMetadata,
    masterKeyRaw: ArrayBuffer,
    password: string,
    recoveryKey: string,
    kind: FolderPasswordKind,
    label: string | undefined,
  ): Promise<FolderMetadata> {
    const salt = this.encryptionService.generateSalt();
    const { encryptionKey, hmacKey } = await this.encryptionService.deriveSecretKeys(password, salt);
    const wrapped = await this.encryptionService.encryptWithKey(masterKeyRaw, encryptionKey);

    const recoverySalt = this.encryptionService.generateSalt();
    const { encryptionKey: recoveryDerivedKey, hmacKey: recoveryHmac } = await this.encryptionService.deriveSecretKeys(
      recoveryKey,
      recoverySalt,
    );
    const recoveryWrapped = await this.encryptionService.encryptWithKey(masterKeyRaw, recoveryDerivedKey);

    const next: FolderMetadata = {
      ...metadata,
      salt: this.metadataManager.arrayBufferToBase64(salt),
      iterations: MASTER_KDF_ITERATIONS,
      wrappedMasterKey: this.metadataManager.arrayBufferToBase64(wrapped.ciphertext),
      masterKeyIV: this.metadataManager.arrayBufferToBase64(wrapped.iv),
      recoverySalt: this.metadataManager.arrayBufferToBase64(recoverySalt),
      wrappedMasterKeyRecovery: this.metadataManager.arrayBufferToBase64(recoveryWrapped.ciphertext),
      recoveryIV: this.metadataManager.arrayBufferToBase64(recoveryWrapped.iv),
      passwordKind: kind,
      passwordLabel: label,
    };
    next.mac = await this.metadataManager.computeMetadataMacWithKey(next, hmacKey);
    next.recoveryMac = await this.metadataManager.computeMetadataMacWithKey(next, recoveryHmac);
    return next;
  }

  private async attachSharedMasterRecovery(
    metadata: FolderMetadata,
    masterKeyRaw: ArrayBuffer,
    masterRecoveryKey: string,
  ): Promise<FolderMetadata> {
    const record = this.master.getMasterRecord();
    if (!record) {
      throw new Error('Master password is not set up.');
    }
    const salt = new Uint8Array(this.metadataManager.base64ToArrayBuffer(record.recoverySalt));
    const { encryptionKey, hmacKey } = await this.encryptionService.deriveSecretKeys(masterRecoveryKey, salt);
    const wrapped = await this.encryptionService.encryptWithKey(masterKeyRaw, encryptionKey);
    const next: FolderMetadata = {
      ...metadata,
      wrappedMasterKeyMasterRecovery: this.metadataManager.arrayBufferToBase64(wrapped.ciphertext),
      masterRecoveryIV: this.metadataManager.arrayBufferToBase64(wrapped.iv),
    };
    next.masterRecoveryMac = await this.metadataManager.computeMetadataMacWithKey(next, hmacKey);
    return next;
  }

  /**
   * Unwraps a folder key trying each slot in order: password, shared
   * master-recovery (master folders), per-folder recovery. Lets convert
   * and change flows accept whichever secret the user has.
   */
  private async unwrapFolderKeyAuto(metadata: FolderMetadata, secret: string): Promise<{ masterKeyRaw: ArrayBuffer }> {
    try {
      const { masterKeyRaw } = await this.getMasterKeyFromSecret(metadata, secret, false);
      return { masterKeyRaw };
    } catch {
      // Fall through to recovery slots.
    }
    if (this.getFolderPasswordKind(metadata) === 'master' && metadata.wrappedMasterKeyMasterRecovery) {
      try {
        return await this.unwrapWithMasterRecovery(metadata, secret);
      } catch {
        // Fall through to the per-folder recovery slot.
      }
    }
    const { masterKeyRaw } = await this.getMasterKeyFromSecret(metadata, secret, true);
    return { masterKeyRaw };
  }

  async convertToCustom(folder: TFolder, currentSecret: string, newPassword: string, label: string): Promise<string> {
    const metadata = await this.metadataManager.readMetadata(folder);
    if (!metadata) {
      throw new Error('Cannot convert folder without metadata.');
    }
    if (this.getFolderPasswordKind(metadata) !== 'master') {
      throw new Error('Folder does not use the master password.');
    }
    if (!newPassword || newPassword.length < 8) {
      throw new Error('New password must be at least 8 characters.');
    }
    const cleanLabel = validateCustomPasswordLabel(label);

    const { masterKeyRaw } = await this.unwrapFolderKeyAuto(metadata, currentSecret);

    const newRecoveryKey = this.master.generateRecoveryKey();
    let next = await this.rewrapFolderKeyWithPassword(
      metadata,
      masterKeyRaw,
      newPassword,
      newRecoveryKey,
      'custom',
      cleanLabel,
    );
    next = {
      ...next,
      wrappedMasterKeyMasterRecovery: undefined,
      masterRecoveryIV: undefined,
      masterRecoveryMac: undefined,
    };
    await this.metadataManager.writeMetadata(folder.path, next);
    this.telemetry?.trackEvent('password_converted', { direction: 'to_custom' });
    return newRecoveryKey;
  }

  async convertToMaster(folder: TFolder, currentSecret: string, masterPassword: string): Promise<void> {
    const record = this.master.getMasterRecord();
    if (!record) {
      throw new Error('Master password is not set up.');
    }
    if (!(await this.master.verifyMasterRecord(record, masterPassword))) {
      throw new Error('Incorrect master password.');
    }
    const metadata = await this.metadataManager.readMetadata(folder);
    if (!metadata) {
      throw new Error('Cannot convert folder without metadata.');
    }
    if (this.getFolderPasswordKind(metadata) === 'master') {
      throw new Error('Folder already uses the master password.');
    }

    const { masterKeyRaw } = await this.unwrapFolderKeyAuto(metadata, currentSecret);

    const masterRecoveryKey = await this.master.unwrapMasterRecoveryKey(masterPassword);
    let next = await this.rewrapFolderKeyWithPassword(
      metadata,
      masterKeyRaw,
      masterPassword,
      // Per-folder recovery slot still exists as a fallback; the shared
      // master recovery slot is attached right after.
      this.master.generateRecoveryKey(),
      'master',
      undefined,
    );
    next = await this.attachSharedMasterRecovery(next, masterKeyRaw, masterRecoveryKey);
    await this.metadataManager.writeMetadata(folder.path, next);
    this.telemetry?.trackEvent('password_converted', { direction: 'to_master' });
  }

  async changeCustomPassword(folder: TFolder, currentSecret: string, newPassword: string): Promise<string> {
    const metadata = await this.metadataManager.readMetadata(folder);
    if (!metadata) {
      throw new Error('Cannot change password without metadata.');
    }
    if (this.getFolderPasswordKind(metadata) !== 'custom') {
      throw new Error('Folder uses the master password. Convert it to a custom password first.');
    }
    if (!newPassword || newPassword.length < 8) {
      throw new Error('New password must be at least 8 characters.');
    }
    const { masterKeyRaw } = await this.unwrapFolderKeyAuto(metadata, currentSecret);
    const newRecoveryKey = this.master.generateRecoveryKey();
    const next = await this.rewrapFolderKeyWithPassword(
      metadata,
      masterKeyRaw,
      newPassword,
      newRecoveryKey,
      'custom',
      sanitizePasswordLabel(metadata.passwordLabel),
    );
    await this.metadataManager.writeMetadata(folder.path, next);
    this.telemetry?.trackEvent('custom_password_changed', {});
    return newRecoveryKey;
  }

  /**
   * Renames a custom password's title. No crypto involved. Requires the
   * current secret when the folder is locked so labels cannot be rewritten
   * without proving access.
   */
  async relabelFolder(folder: TFolder, label: string, currentSecret?: string): Promise<void> {
    const metadata = await this.metadataManager.readMetadata(folder);
    if (!metadata) {
      throw new Error('Cannot relabel folder without metadata.');
    }
    if (this.getFolderPasswordKind(metadata) !== 'custom') {
      throw new Error('Only custom passwords have titles. Master password folders need no label.');
    }
    const cleanLabel = validateCustomPasswordLabel(label);
    if (!this.isUnlocked(folder)) {
      if (!currentSecret) {
        throw new Error('Password is required to relabel a locked folder.');
      }
      const verified = await this.verifyFolderSecret(folder, currentSecret);
      if (!verified) {
        throw new Error('Authentication failed: Invalid password');
      }
    }
    await this.metadataManager.writeMetadata(folder.path, { ...metadata, passwordLabel: cleanLabel });
    this.telemetry?.trackEvent('password_relabelled', {});
  }

  private async unwrapWithMasterRecovery(
    metadata: FolderMetadata,
    recoveryKey: string,
  ): Promise<{ masterKeyRaw: ArrayBuffer }> {
    const record = this.master.getMasterRecord();
    if (!record || !metadata.wrappedMasterKeyMasterRecovery || !metadata.masterRecoveryIV) {
      throw new Error('Master recovery is not available for this folder.');
    }
    const salt = new Uint8Array(this.metadataManager.base64ToArrayBuffer(record.recoverySalt));
    const { encryptionKey } = await this.encryptionService.deriveSecretKeys(recoveryKey, salt);
    const wrappedMK = new Uint8Array(this.metadataManager.base64ToArrayBuffer(metadata.wrappedMasterKeyMasterRecovery));
    const mkIV = new Uint8Array(this.metadataManager.base64ToArrayBuffer(metadata.masterRecoveryIV));
    const masterKeyRaw = await this.encryptionService.decryptWithKey(wrappedMK, encryptionKey, mkIV).catch(() => {
      throw new Error('Authentication failed: Invalid recovery key');
    });
    return { masterKeyRaw };
  }

  async getMasterKeyFromSecret(
    metadata: FolderMetadata,
    secret: string,
    isRecovery: boolean,
    cache?: KeyDerivationCache,
  ): Promise<{ masterKey: CryptoKey; hmacKey: CryptoKey; masterKeyRaw: ArrayBuffer }> {
    try {
      return await this.unwrapMasterKeySlot(metadata, secret, isRecovery, cache);
    } catch (error: unknown) {
      if (isRecovery || !this.hasPreviousPasswordWrap(metadata)) {
        throw error;
      }
      // The current wrap was rewritten during a master-password rotation
      // whose settings save or cleanup has not finished. The previous wrap
      // still opens the folder with the old password.
      return await this.unwrapMasterKeySlot(this.metadataWithPreviousWrap(metadata), secret, false, cache);
    }
  }

  private async unwrapMasterKeySlot(
    metadata: FolderMetadata,
    secret: string,
    isRecovery: boolean,
    cache?: KeyDerivationCache,
  ): Promise<{ masterKey: CryptoKey; hmacKey: CryptoKey; masterKeyRaw: ArrayBuffer }> {
    const encodedSalt = isRecovery ? metadata.recoverySalt : metadata.salt;
    const wrappedMaster = isRecovery ? metadata.wrappedMasterKeyRecovery : metadata.wrappedMasterKey;
    const wrappedIV = isRecovery ? metadata.recoveryIV : metadata.masterKeyIV;

    if (!encodedSalt || !wrappedMaster || !wrappedIV) {
      throw new Error('Metadata is missing required key material.');
    }

    const salt = new Uint8Array(this.metadataManager.base64ToArrayBuffer(encodedSalt));
    // Single PBKDF2 execution split into wrapping + MAC keys (previously two).
    const { encryptionKey, hmacKey } = cache
      ? await cache.deriveSecretKeys(secret, salt)
      : await this.encryptionService.deriveSecretKeys(secret, salt);

    const isValidMac = await this.metadataManager.verifyMetadataMacWithKey(metadata, hmacKey, isRecovery);
    if (!isValidMac) {
      throw new Error('Authentication failed: Metadata tampering detected');
    }

    const wrappedMK = new Uint8Array(this.metadataManager.base64ToArrayBuffer(wrappedMaster));
    const mkIV = new Uint8Array(this.metadataManager.base64ToArrayBuffer(wrappedIV));

    const masterKeyRaw = await this.encryptionService.decryptWithKey(wrappedMK, encryptionKey, mkIV).catch(() => {
      throw new Error('Authentication failed: Invalid key');
    });
    const masterKey = await this.encryptionService.importKey(masterKeyRaw, false);

    const tokenData = new Uint8Array(this.metadataManager.base64ToArrayBuffer(metadata.testToken));
    const iv = tokenData.slice(0, 12);
    const ciphertext = tokenData.slice(12);

    const resultBuffer = await this.encryptionService.decryptWithKey(ciphertext, masterKey, iv).catch(() => {
      throw new Error('Authentication failed: Verification failed');
    });
    const resultStr = new TextDecoder().decode(resultBuffer);

    if (resultStr !== 'OBSIDIAN_ENCRYPTED_VERIFICATION') {
      throw new Error('Authentication failed: Token mismatch');
    }

    return { masterKey, hmacKey, masterKeyRaw };
  }
}
