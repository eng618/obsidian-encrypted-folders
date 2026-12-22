import type { App, TFile } from 'obsidian';
import { TFolder, normalizePath } from 'obsidian';

import type { FolderLifecycleState, FolderMetadata } from '../models/FolderState';
import type { FolderPasswordKind, MasterPasswordRecord } from '../models/PasswordManagement';
import { sanitizePasswordLabel } from '../models/PasswordManagement';
import type { AutoLockSettings, IdleLockCountdown } from './AutoLockManager';
import { AutoLockManager } from './AutoLockManager';
import type { FolderProcessingOptions } from './BatchProcessor';
import { BatchProcessor } from './BatchProcessor';
import type { EncryptionService } from './EncryptionService';
import { KeyDerivationCache } from './EncryptionService';
import { EncryptedFileFormat } from './files/EncryptedFileFormat';
import { EncryptedFileProcessor } from './files/EncryptedFileProcessor';
import type { FileService } from './FileService';
import { FolderReadme } from './folders/FolderReadme';
import { FolderRegistry } from './folders/FolderRegistry';
import { FolderSession } from './folders/FolderSession';
import { FolderStatusService } from './folders/FolderStatusService';
import { MetadataManager } from './MetadataManager';
import { FolderPasswordService } from './passwords/FolderPasswordService';
import { MasterPasswordRotation } from './passwords/MasterPasswordRotation';
import { MasterPasswordService } from './passwords/MasterPasswordService';
import { bucketCount, type TelemetrySink } from './TelemetryService';

export type { AutoLockSettings, IdleLockCountdown } from './AutoLockManager';
export type {
  FolderProcessingOperation,
  FolderProcessingOptions,
  FolderProcessingProgress,
  FolderProcessingStatus,
} from './BatchProcessor';

export interface MasterPasswordStore {
  load(): MasterPasswordRecord | null | undefined;
  save(record: MasterPasswordRecord | null): Promise<void>;
}

export interface FolderServiceDeps {
  onStatusChanged?: () => void;
  metadataManager?: MetadataManager;
  autoLockManager?: AutoLockManager;
  batchProcessor?: BatchProcessor;
  telemetry?: TelemetrySink;
  masterPasswordStore?: MasterPasswordStore;
}

export interface CreateEncryptedFolderPasswordOptions {
  kind?: FolderPasswordKind;
  label?: string;
  /**
   * Shared master recovery key plaintext. Required when kind is 'master'
   * so the folder key is also wrapped for master-recovery unlock.
   */
  masterRecoveryKey?: string;
}

export interface FolderPasswordSummary {
  path: string;
  kind: FolderPasswordKind;
  label?: string;
}

export interface MasterPasswordChangeResult {
  rotated: number;
  total: number;
  /** Folders whose previous password wrap could not be deleted yet. */
  previousWrapsRemaining: number;
}

export type FolderLockVia = 'manual' | 'background' | 'idle' | 'unload';

export class FolderService {
  private autoLockInProgress = false;
  private debugLogging = false;

  private readonly onStatusChanged?: () => void;
  private metadataManager: MetadataManager;
  private autoLockManager: AutoLockManager;
  private batchProcessor: BatchProcessor;
  private telemetry: TelemetrySink | undefined;
  private masterPasswordStore: MasterPasswordStore | undefined;

  private readonly registry: FolderRegistry;
  private readonly readme = new FolderReadme();
  private readonly README_FILE_NAME = 'README_ENCRYPTED.md';
  private readonly META_FILE_NAME = 'obsidian-folder-meta.json';
  dispose() {
    this.registry.dispose();
  }
  private readonly session = new FolderSession(() => {
    this.status.invalidate();
    this.onStatusChanged?.();
  });
  private readonly status: FolderStatusService;
  getFolderStatus(folder: TFolder) {
    return this.status.get(folder);
  }
  invalidateStatus(path: string) {
    this.status.invalidate(path);
  }
  private readonly format = new EncryptedFileFormat();
  private readonly processor: EncryptedFileProcessor;
  private readonly master: MasterPasswordService;
  private readonly passwords: FolderPasswordService;
  private readonly rotation: MasterPasswordRotation;
  constructor(
    private encryptionService: EncryptionService,
    private fileService: FileService,
    _app: App,
    deps: FolderServiceDeps = {},
  ) {
    this.onStatusChanged = deps.onStatusChanged;
    this.metadataManager =
      deps.metadataManager ??
      new MetadataManager(this.encryptionService, this.fileService, (msg, data) => this.debug(msg, data));
    this.autoLockManager = deps.autoLockManager ?? new AutoLockManager();
    this.batchProcessor = deps.batchProcessor ?? new BatchProcessor([this.META_FILE_NAME, this.README_FILE_NAME]);
    this.telemetry = deps.telemetry;
    this.masterPasswordStore = deps.masterPasswordStore;
    const debug = (message: string, data?: unknown) => this.debug(message, data);
    this.master = new MasterPasswordService(
      encryptionService,
      this.metadataManager,
      this.telemetry,
      () => this.masterPasswordStore,
      () => this.listFolderPasswordKinds(),
    );
    this.passwords = new FolderPasswordService(
      encryptionService,
      this.metadataManager,
      this.telemetry,
      fileService,
      debug,
      this.master,
      () => this.registry.encryptedFolders,
      (folder) => this.isUnlocked(folder),
    );
    this.rotation = new MasterPasswordRotation(
      encryptionService,
      this.metadataManager,
      this.telemetry,
      fileService,
      debug,
      this.master,
      this.passwords,
    );
    this.processor = new EncryptedFileProcessor(
      encryptionService,
      fileService,
      this.batchProcessor,
      this.format,
      (msg, data) => this.debug(msg, data),
    );
    this.status = new FolderStatusService(this, this.batchProcessor);
    this.registry = new FolderRegistry(
      fileService,
      this.metadataManager,
      (msg, data) => this.debug(msg, data),
      () => this.rotation.clearCommittedPreviousWraps(),
      () => {
        this.status.invalidate();
        this.onStatusChanged?.();
      },
    );
  }

  setMasterPasswordStore(store: MasterPasswordStore | undefined): void {
    this.masterPasswordStore = store;
  }

  setDebugLogging(enabled: boolean): void {
    this.debugLogging = enabled;
  }

  setAutoLockSettings(settings: AutoLockSettings): void {
    this.autoLockManager.setAutoLockSettings(settings);
  }

  /**
   * Creates a session-scoped derivation cache for password-retry flows.
   * The caller owns its lifetime and must clear() it when the prompt
   * session ends (e.g. modal close) to drop derived key material promptly.
   */
  createDerivationCache(): KeyDerivationCache {
    return new KeyDerivationCache((password, salt) => this.encryptionService.deriveSecretKeys(password, salt));
  }

  recordActivityForPath(path: string, timestamp = Date.now()): void {
    const folderKey = normalizePath(path);
    if (!this.session.has(folderKey)) {
      return;
    }

    this.autoLockManager.recordActivityForPath(path, timestamp);
  }

  recordActivityForItem(item: TFile | TFolder | null, timestamp = Date.now()): void {
    if (!item) {
      return;
    }

    const folderKey = this.getTrackedFolderKey(item);
    if (!folderKey) {
      return;
    }

    this.autoLockManager.recordActivityForPath(folderKey, timestamp);
  }

  getUnlockedFolderPaths(): string[] {
    return this.session.paths();
  }

  requestSyncFolders(reason = 'event', forceFullScan = false): void {
    return this.registry.requestSyncFolders(reason, forceFullScan);
  }
  debug(message: string, data?: unknown): void {
    if (!this.debugLogging) {
      return;
    }

    if (data === undefined) {
      // oxlint-disable-next-line no-console -- debug() is the opt-in logging sink
      console.debug(`[EncryptedFolders] ${message}`);
      return;
    }

    // oxlint-disable-next-line no-console -- debug() is the opt-in logging sink
    console.debug(`[EncryptedFolders] ${message}`, data);
  }

  private getTrackedFolderKey(item: TFile | TFolder): string | null {
    if (item instanceof TFolder) {
      const folderKey = normalizePath(item.path);
      if (this.session.has(folderKey)) {
        return folderKey;
      }
    }

    const encryptedParent = this.getEncryptedParent(item);
    if (!encryptedParent) {
      return null;
    }

    const parentKey = normalizePath(encryptedParent.path);
    return this.session.has(parentKey) ? parentKey : null;
  }

  getIdleLockCountdowns(timestamp = Date.now()): IdleLockCountdown[] {
    return this.autoLockManager.getIdleLockCountdowns(this.getUnlockedFolderPaths(), timestamp);
  }

  getNextIdleLockCountdown(timestamp = Date.now()): IdleLockCountdown | null {
    return this.autoLockManager.getNextIdleLockCountdown(this.getUnlockedFolderPaths(), timestamp);
  }

  private async lockTrackedFolders(
    folderPaths?: string[],
    options?: FolderProcessingOptions,
    via: FolderLockVia = 'manual',
  ): Promise<boolean> {
    let lockedAny = false;
    const paths = folderPaths ?? this.session.paths();

    for (const path of paths) {
      const folder = this.fileService.getAbstractFileByPath(path);
      if (folder instanceof TFolder) {
        await this.lockFolder(folder, options, via);
        lockedAny = true;
        continue;
      }

      this.session.forget(path);
      this.autoLockManager.removePath(path);
    }

    return lockedAny;
  }

  private async runAutoLock(reason: 'background' | 'idle', folderPaths?: string[]): Promise<boolean> {
    const paths = folderPaths ?? this.session.paths();
    if (this.autoLockInProgress || paths.length === 0) {
      return false;
    }

    this.autoLockInProgress = true;

    try {
      const locked = await this.lockTrackedFolders(paths, undefined, reason);
      if (locked) {
        this.debug('folders auto-locked', { reason });
        this.telemetry?.trackEvent('auto_lock_triggered', {
          via: reason,
          folder_count_bucket: bucketCount(paths.length),
        });
      }
      return locked;
    } finally {
      this.autoLockInProgress = false;
    }
  }

  async runBackgroundAutoLock(): Promise<boolean> {
    if (!this.autoLockManager.getAutoLockSettings().lockOnBackground) {
      return false;
    }

    return this.runAutoLock('background');
  }

  async runIdleAutoLock(timestamp = Date.now()): Promise<boolean> {
    const expiredPaths = this.autoLockManager.getExpiredUnlockedFolderPaths(this.getUnlockedFolderPaths(), timestamp);
    if (expiredPaths.length === 0) {
      return false;
    }

    return this.runAutoLock('idle', expiredPaths);
  }

  private async readMetadata(folder: TFolder): Promise<FolderMetadata | null> {
    return this.metadataManager.readMetadata(folder);
  }

  private async writeMetadata(folderPath: string, metadata: FolderMetadata): Promise<void> {
    await this.metadataManager.writeMetadata(folderPath, metadata);
  }

  private async transitionMetadataState(
    folder: TFolder,
    metadata: FolderMetadata,
    state: FolderLifecycleState,
    lastError?: string,
  ): Promise<FolderMetadata> {
    return this.metadataManager.transitionMetadataState(folder, metadata, state, lastError);
  }

  private countLockedFiles(folder: TFolder): number {
    return this.batchProcessor.countLockedFiles(folder);
  }

  getPlaintextFilesInLockedFolder(folder: TFolder): TFile[] {
    if (!this.isEncryptedFolder(folder) || this.isUnlocked(folder)) {
      return [];
    }

    return this.batchProcessor.collectPlaintextFiles(folder);
  }

  getFoldersWithPlaintext(): { path: string; count: number }[] {
    const pending: { path: string; count: number }[] = [];
    for (const path of this.registry.encryptedFolders) {
      const folder = this.fileService.getAbstractFileByPath(path);
      if (!(folder instanceof TFolder) || this.isTransitioning(folder)) continue;
      const { count } = this.getFolderStatus(folder);
      if (count) pending.push({ path, count });
    }
    return pending;
  }

  onFolderTransition(listener: (folder: TFolder) => void): () => void {
    return this.session.onFolderTransition(listener);
  }
  isTransitioning(folder: TFolder): boolean {
    return this.session.isTransitioning(folder);
  }
  findLockedEncryptedParentWithPlaintext(item: TFile | TFolder): TFolder | null {
    const folder = item instanceof TFolder && this.isEncryptedFolder(item) ? item : this.getEncryptedParent(item);
    if (!folder || this.isUnlocked(folder) || this.isTransitioning(folder)) {
      return null;
    }

    this.invalidateStatus(folder.path);
    return this.getFolderStatus(folder).kind === 'partially-encrypted' ? folder : null;
  }

  async reconcileFolderState(folder: TFolder): Promise<void> {
    if (this.isTransitioning(folder)) return;
    let metadata;
    try {
      metadata = await this.readMetadata(folder);
    } catch (error: unknown) {
      // Event-path caller; corrupt metadata cannot be reconciled. Log and
      // leave the folder locked rather than throwing into an unhandled
      // rejection or treating it as unencrypted.
      this.status.markError(folder);
      this.debug('reconcile skipped: unreadable metadata', { folder: folder.path, error: String(error) });
      return;
    }
    if (!metadata || this.isTransitioning(folder)) {
      return;
    }

    if (metadata.state === 'locking') {
      const readmePath = this.readme.getReadmePath(folder.path);
      if (!this.fileService.exists(readmePath)) {
        await this.fileService.writeBinary(
          readmePath,
          new TextEncoder().encode(this.readme.buildReadmeContent(folder)).buffer,
        );
      }
      await this.transitionMetadataState(folder, metadata, 'locked');
      return;
    }

    if (metadata.state === 'unlocking') {
      const lockedFiles = this.countLockedFiles(folder);
      const nextState: FolderLifecycleState = lockedFiles === 0 ? 'unlocked' : 'locked';
      await this.transitionMetadataState(folder, metadata, nextState);
    }
  }

  async createEncryptedFolder(
    folder: TFolder,
    password: string,
    lockImmediately = false,
    options?: FolderProcessingOptions,
    passwordOptions?: CreateEncryptedFolderPasswordOptions,
  ): Promise<string> {
    if (this.isInsideEncryptedFolder(folder)) {
      throw new Error('Nested encryption is not allowed. A parent folder is already encrypted.');
    }

    const kind: FolderPasswordKind = passwordOptions?.kind ?? 'custom';
    const label = kind === 'custom' ? sanitizePasswordLabel(passwordOptions?.label) : undefined;
    let masterRecoveryKey: string | undefined;
    if (kind === 'master') {
      const record = this.masterPasswordStore?.load();
      if (!record) {
        throw new Error('Master password is not set up. Set it up in settings first.');
      }
      if (!passwordOptions?.masterRecoveryKey) {
        throw new Error('Master recovery key material is required to encrypt with the master password.');
      }
      masterRecoveryKey = passwordOptions.masterRecoveryKey;
    }

    const recoveryKey = kind === 'master' ? masterRecoveryKey : this.generateRecoveryKey();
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
      const record = this.masterPasswordStore?.load();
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

    const finish = this.session.beginTransition(folder);
    try {
      await this.writeMetadata(folder.path, metadata);

      if (lockImmediately) {
        try {
          const encryptedCount = await this.encryptFolderContents(folder, masterKey, options);
          metadata = {
            ...metadata,
            expectedLockedFiles: encryptedCount,
          };
          await this.fileService.writeBinary(
            this.readme.getReadmePath(folder.path),
            new TextEncoder().encode(this.readme.buildReadmeContent(folder)).buffer,
          );
          metadata = await this.transitionMetadataState(folder, metadata, 'locked');
        } catch (error: unknown) {
          await this.transitionMetadataState(folder, metadata, 'error', String(error));
          throw error instanceof Error ? error : new Error(String(error));
        }
      } else {
        this.session.unlock(normalizePath(folder.path), masterKey);
        this.recordActivityForPath(folder.path);
        metadata = await this.transitionMetadataState(folder, metadata, 'unlocked');
      }
    } finally {
      finish();
    }

    this.registry.encryptedFolders.add(normalizePath(folder.path));
    this.status.invalidate();
    this.invalidateEncryptedParentCache();
    this.debug('encrypted folder created', { folder: folder.path, state: metadata.state });
    this.telemetry?.trackEvent('folder_encrypted', {
      lock_immediately: lockImmediately,
      password_kind: kind,
      file_count_bucket:
        lockImmediately && typeof metadata.expectedLockedFiles === 'number'
          ? bucketCount(metadata.expectedLockedFiles)
          : 'pending',
    });
    return recoveryKey;
  }

  generateRecoveryKey(): string {
    return this.master.generateRecoveryKey();
  }
  hasMasterPassword(): boolean {
    return this.master.hasMasterPassword();
  }
  getMasterRecord(): MasterPasswordRecord | null {
    return this.master.getMasterRecord();
  }
  async verifyMasterPassword(password: string): Promise<boolean> {
    return this.master.verifyMasterPassword(password);
  }
  async verifyMasterRecoveryKey(recoveryKey: string): Promise<boolean> {
    return this.master.verifyMasterRecoveryKey(recoveryKey);
  }
  async unwrapMasterRecoveryKey(masterPassword: string): Promise<string> {
    return this.master.unwrapMasterRecoveryKey(masterPassword);
  }
  async setupMasterPassword(password: string, recoveryKey?: string): Promise<string> {
    return this.master.setupMasterPassword(password, recoveryKey);
  }
  async changeMasterPassword(oldPassword: string, newPassword: string): Promise<MasterPasswordChangeResult> {
    return this.rotation.changeMasterPassword(oldPassword, newPassword);
  }
  async removeMasterPassword(password: string): Promise<void> {
    return this.master.removeMasterPassword(password);
  }
  getFolderPasswordKind(metadata: FolderMetadata | null | undefined): FolderPasswordKind {
    return this.passwords.getFolderPasswordKind(metadata);
  }
  async readFolderMetadata(folder: TFolder): Promise<FolderMetadata | null> {
    return this.passwords.readFolderMetadata(folder);
  }
  async verifyFolderSecret(folder: TFolder, secret: string): Promise<boolean> {
    return this.passwords.verifyFolderSecret(folder, secret);
  }
  async listFolderPasswordKinds(): Promise<FolderPasswordSummary[]> {
    return this.passwords.listFolderPasswordKinds();
  }
  /**
   * Unlock attempt that also accepts the shared master recovery key in the
   * main password box for master-kind folders. Dedicated recovery menus
   * should still use unlockFolder with isRecovery=true for explicitness.
   */
  async unlockFolderWithAutoDetect(
    folder: TFolder,
    secret: string,
    options?: FolderProcessingOptions,
    derivationCache?: KeyDerivationCache,
  ): Promise<boolean> {
    if (await this.unlockFolder(folder, secret, false, options, derivationCache)) {
      return true;
    }
    let metadata: FolderMetadata | null = null;
    try {
      metadata = await this.readMetadata(folder);
    } catch {
      return false;
    }
    if (!metadata || this.getFolderPasswordKind(metadata) !== 'master') {
      return false;
    }
    if (!metadata.wrappedMasterKeyMasterRecovery || !metadata.masterRecoveryIV) {
      return false;
    }
    const record = this.masterPasswordStore?.load();
    if (!record) {
      return false;
    }
    const finish = this.session.beginTransition(folder);
    try {
      const salt = new Uint8Array(this.metadataManager.base64ToArrayBuffer(record.recoverySalt));
      const { encryptionKey } = derivationCache
        ? await derivationCache.deriveSecretKeys(secret, salt)
        : await this.encryptionService.deriveSecretKeys(secret, salt);
      const wrappedMK = new Uint8Array(
        this.metadataManager.base64ToArrayBuffer(metadata.wrappedMasterKeyMasterRecovery),
      );
      const mkIV = new Uint8Array(this.metadataManager.base64ToArrayBuffer(metadata.masterRecoveryIV));
      const masterKeyRaw = await this.encryptionService.decryptWithKey(wrappedMK, encryptionKey, mkIV);
      const masterKey = await this.encryptionService.importKey(masterKeyRaw, false);
      // Reuse the standard path for file decryption + state transitions by
      // re-entering unlock via a synthetic success: decrypt contents here.
      const lockedFiles = this.countLockedFiles(folder);
      const expectedLockedFiles = metadata.expectedLockedFiles;
      if (typeof expectedLockedFiles === 'number' && expectedLockedFiles > 0 && lockedFiles < expectedLockedFiles) {
        throw new Error(
          `Encrypted files are still syncing (${lockedFiles}/${expectedLockedFiles}). Please wait and try again.`,
        );
      }
      metadata = await this.transitionMetadataState(folder, metadata, 'unlocking');
      const decryptErrors = await this.decryptFolderContents(folder, masterKey, options);
      const readmeFile = this.fileService.getFile(this.readme.getReadmePath(folder.path));
      if (readmeFile) {
        await this.fileService.deleteFile(readmeFile);
      }
      this.session.unlock(normalizePath(folder.path), masterKey);
      this.recordActivityForPath(folder.path);
      const partialError =
        decryptErrors.length > 0
          ? `Partial decrypt: ${decryptErrors.length} file(s) could not be restored and remain locked: ${decryptErrors.map((e) => e.path).join(', ')}`
          : undefined;
      await this.transitionMetadataState(folder, metadata, 'unlocked', partialError);
      this.telemetry?.trackEvent('folder_unlocked', { via: 'master_recovery_auto', success: true });
      return true;
    } catch (error: unknown) {
      this.debug('master recovery auto-detect failed', { folder: folder.path, error: String(error) });
      return false;
    } finally {
      finish();
    }
  }

  async convertToCustom(folder: TFolder, currentSecret: string, newPassword: string, label: string): Promise<string> {
    return this.passwords.convertToCustom(folder, currentSecret, newPassword, label);
  }
  async convertToMaster(folder: TFolder, currentSecret: string, masterPassword: string): Promise<void> {
    return this.passwords.convertToMaster(folder, currentSecret, masterPassword);
  }
  async changeCustomPassword(folder: TFolder, currentSecret: string, newPassword: string): Promise<string> {
    return this.passwords.changeCustomPassword(folder, currentSecret, newPassword);
  }
  async relabelFolder(folder: TFolder, label: string, currentSecret?: string): Promise<void> {
    return this.passwords.relabelFolder(folder, label, currentSecret);
  }
  async encryptFolderContents(folder: TFolder, key: CryptoKey, options?: FolderProcessingOptions): Promise<number> {
    return this.processor.encryptFolderContents(folder, key, options);
  }
  async decryptFolderContents(
    folder: TFolder,
    key: CryptoKey,
    options?: FolderProcessingOptions,
  ): Promise<{ path: string; error: unknown }[]> {
    return this.processor.decryptFolderContents(folder, key, options);
  }
  async encryptFile(file: TFile, key: CryptoKey): Promise<boolean> {
    return this.processor.encryptFile(file, key);
  }
  async decryptFile(file: TFile, key: CryptoKey): Promise<void> {
    return this.processor.decryptFile(file, key);
  }
  async syncFolders(retries = 3, retryDelayMs = 300, forceFullScan = false): Promise<void> {
    return this.registry.syncFolders(retries, retryDelayMs, forceFullScan);
  }
  isEncryptedFolder(folder: TFolder): boolean {
    return this.registry.isEncryptedFolder(folder);
  }
  getEncryptedParent(file: TFile | TFolder): TFolder | null {
    return this.registry.getEncryptedParent(file);
  }
  invalidateEncryptedParentCache(): void {
    return this.registry.invalidateEncryptedParentCache();
  }
  isInsideEncryptedFolder(file: TFile | TFolder): boolean {
    return this.registry.isInsideEncryptedFolder(file);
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
      this.debug('migrated missing metadata MAC', { isRecovery });
      return migrated;
    } catch (error: unknown) {
      this.debug('MAC migration skipped', { error: String(error) });
      return metadata;
    }
  }

  async unlockFolder(
    folder: TFolder,
    secret: string,
    isRecovery = false,
    options?: FolderProcessingOptions,
    derivationCache?: KeyDerivationCache,
  ): Promise<boolean> {
    const refused = (reason: string): false => {
      this.debug(reason, { folder: folder.path });
      this.telemetry?.trackEvent('folder_unlocked', {
        via: isRecovery ? 'recovery' : 'password',
        success: false,
      });
      return false;
    };

    let metadata;
    try {
      metadata = await this.readMetadata(folder);
    } catch (error: unknown) {
      // Corrupt/unsupported metadata fails closed: refuse to unlock.
      this.debug('unlock refused: unreadable metadata', { folder: folder.path, error: String(error) });
      this.telemetry?.trackEvent('error', { area: 'metadata' });
      return false;
    }
    if (!metadata) {
      return refused('unlock refused: missing metadata');
    }

    await this.reconcileFolderState(folder);
    try {
      metadata = await this.readMetadata(folder);
    } catch (error: unknown) {
      this.debug('unlock refused: unreadable metadata', { folder: folder.path, error: String(error) });
      this.telemetry?.trackEvent('error', { area: 'metadata' });
      return false;
    }
    if (!metadata) {
      return refused('unlock refused: missing metadata');
    }

    const finish = this.session.beginTransition(folder);
    try {
      const lockedFiles = this.countLockedFiles(folder);
      const expectedLockedFiles = metadata.expectedLockedFiles;
      if (typeof expectedLockedFiles === 'number' && expectedLockedFiles > 0 && lockedFiles < expectedLockedFiles) {
        throw new Error(
          `Encrypted files are still syncing (${lockedFiles}/${expectedLockedFiles}). Please wait and try again.`,
        );
      }

      metadata = await this.transitionMetadataState(folder, metadata, 'unlocking');

      const { masterKey, hmacKey } = await this.passwords.getMasterKeyFromSecret(
        metadata,
        secret,
        isRecovery,
        derivationCache,
      );

      const decryptErrors = await this.decryptFolderContents(folder, masterKey, options);

      const readmeFile = this.fileService.getFile(this.readme.getReadmePath(folder.path));
      if (readmeFile) {
        await this.fileService.deleteFile(readmeFile);
      }

      this.session.unlock(normalizePath(folder.path), masterKey);
      this.recordActivityForPath(folder.path);
      metadata = await this.migrateMissingMac(metadata, hmacKey, isRecovery);
      // Partial failures leave restorable files behind as .locked; record
      // them on the unlocked state instead of silently reporting success.
      const partialError =
        decryptErrors.length > 0
          ? `Partial decrypt: ${decryptErrors.length} file(s) could not be restored and remain locked: ${decryptErrors
              .map((e) => e.path)
              .join(', ')}`
          : undefined;
      await this.transitionMetadataState(folder, metadata, 'unlocked', partialError);
      this.debug('folder unlocked', { folder: folder.path, isRecovery });
      this.telemetry?.trackEvent('folder_unlocked', {
        via: isRecovery ? 'recovery' : 'password',
        success: true,
      });
      return true;
    } catch (error: unknown) {
      await this.transitionMetadataState(folder, metadata, 'error', String(error));
      this.debug('unlock error', { folder: folder.path, error });
      this.telemetry?.trackEvent('folder_unlocked', {
        via: isRecovery ? 'recovery' : 'password',
        success: false,
      });
      return false;
    } finally {
      finish();
    }
  }

  async reprocessLockedFolder(
    folder: TFolder,
    secret: string,
    isRecovery = false,
    options?: FolderProcessingOptions,
    derivationCache?: KeyDerivationCache,
  ): Promise<boolean> {
    if (!this.isEncryptedFolder(folder) || this.isUnlocked(folder)) {
      return false;
    }

    let metadata;
    try {
      metadata = await this.readMetadata(folder);
    } catch (error: unknown) {
      this.debug('reprocess refused: unreadable metadata', { folder: folder.path, error: String(error) });
      return false;
    }
    if (!metadata) {
      return false;
    }

    await this.reconcileFolderState(folder);
    try {
      metadata = await this.readMetadata(folder);
    } catch (error: unknown) {
      this.debug('reprocess refused: unreadable metadata', { folder: folder.path, error: String(error) });
      return false;
    }
    if (!metadata) {
      return false;
    }

    const plaintextFiles = this.getPlaintextFilesInLockedFolder(folder);
    if (plaintextFiles.length === 0) {
      return true;
    }

    if (this.isUnlocked(folder) || this.isTransitioning(folder)) return false;
    const finish = this.session.beginTransition(folder, true);
    try {
      const { masterKey } = await this.passwords.getMasterKeyFromSecret(metadata, secret, isRecovery, derivationCache);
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

          return await this.encryptFile(currentFile, masterKey);
        },
      );

      if (!this.fileService.exists(this.readme.getReadmePath(folder.path))) {
        await this.fileService.writeBinary(
          this.readme.getReadmePath(folder.path),
          new TextEncoder().encode(this.readme.buildReadmeContent(folder)).buffer,
        );
      }

      await this.writeMetadata(folder.path, {
        ...metadata,
        expectedLockedFiles: this.countLockedFiles(folder),
        state: 'locked',
        lastTransitionAt: Date.now(),
        lastError: undefined,
      });

      this.debug('locked folder reprocessed', { folder: folder.path, encryptedAny: results.some(Boolean) });
      return true;
    } catch (error: unknown) {
      await this.transitionMetadataState(folder, metadata, 'error', String(error));
      this.debug('locked folder reprocess error', { folder: folder.path, error });
      return false;
    } finally {
      finish();
    }
  }

  async lockFolder(folder: TFolder, options?: FolderProcessingOptions, via: FolderLockVia = 'manual'): Promise<void> {
    const folderKey = normalizePath(folder.path);
    const key = this.session.keyForLock(folderKey);
    if (!key) {
      return;
    }

    let metadata = await this.readMetadata(folder);
    if (!metadata) {
      throw new Error('Cannot lock folder without metadata.');
    }

    const finish = this.session.beginTransition(folder);
    try {
      metadata = await this.transitionMetadataState(folder, metadata, 'locking');
      const encryptedCount = await this.encryptFolderContents(folder, key, options);
      metadata = {
        ...metadata,
        expectedLockedFiles: encryptedCount,
      };
      await this.fileService.writeBinary(
        this.readme.getReadmePath(folder.path),
        new TextEncoder().encode(this.readme.buildReadmeContent(folder)).buffer,
      );
      this.session.forget(folderKey);
      this.autoLockManager.removePath(folderKey);
      await this.transitionMetadataState(folder, metadata, 'locked');
      this.debug('folder locked', { folder: folder.path });
      this.telemetry?.trackEvent('folder_locked', {
        via,
        file_count_bucket: bucketCount(encryptedCount),
      });
    } catch (error: unknown) {
      await this.transitionMetadataState(folder, metadata, 'error', String(error));
      throw error instanceof Error ? error : new Error(String(error));
    } finally {
      finish();
    }
  }

  async lockAllFolders(options?: FolderProcessingOptions, via: FolderLockVia = 'manual'): Promise<void> {
    await this.lockTrackedFolders(undefined, options, via);
    this.session.clear();
  }

  isUnlocked(folder: TFolder): boolean {
    return this.session.has(normalizePath(folder.path));
  }

  updatePath(oldPath: string, newPath: string): void {
    const oldKey = normalizePath(oldPath);
    const newKey = normalizePath(newPath);

    this.session.updatePath(oldKey, newKey);

    this.autoLockManager.updatePath(oldKey, newKey);

    if (this.registry.encryptedFolders.has(oldKey)) {
      this.registry.encryptedFolders.delete(oldKey);
      this.registry.encryptedFolders.add(newKey);
    }
    this.status.invalidate();
    this.invalidateEncryptedParentCache();
  }

  removePath(path: string): void {
    const key = normalizePath(path);
    this.session.forget(key);
    this.autoLockManager.removePath(key);
    this.registry.encryptedFolders.delete(key);
    this.status.invalidate();
    this.invalidateEncryptedParentCache();
  }

  async removeEncryption(folder: TFolder, password?: string, isRecovery = false): Promise<boolean> {
    if (!this.isUnlocked(folder)) {
      if (!password) {
        throw new Error('Password is required to decrypt and remove encryption.');
      }
      const unlocked = await this.unlockFolder(folder, password, isRecovery);
      if (!unlocked) {
        return false;
      }
    }

    const remainingLocked = this.countLockedFiles(folder);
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
    this.status.invalidate();
    this.invalidateEncryptedParentCache();
    this.telemetry?.trackEvent('encryption_removed', {});

    return true;
  }
}
