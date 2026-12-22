import type { App, TFile } from 'obsidian';
import { TFolder, normalizePath } from 'obsidian';

import type { FolderMetadata } from '../models/FolderState';
import { completed } from '../models/OperationResult';
import type { FolderPasswordKind, MasterPasswordRecord } from '../models/PasswordManagement';
import type { AutoLockSettings, IdleLockCountdown } from './AutoLockManager';
import { AutoLockManager } from './AutoLockManager';
import type { FolderProcessingOptions } from './BatchProcessor';
import { BatchProcessor } from './BatchProcessor';
import type { EncryptionService } from './EncryptionService';
import { KeyDerivationCache } from './EncryptionService';
import { EncryptedFileFormat } from './files/EncryptedFileFormat';
import { EncryptedFileProcessor } from './files/EncryptedFileProcessor';
import type { FileService } from './FileService';
import { FolderLifecycle } from './folders/FolderLifecycle';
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
  private disposed = false;
  dispose() {
    this.registry.dispose();
    this.disposed = true;
  }
  private readonly session = new FolderSession((path) => {
    this.status.invalidate(path);
    if (!this.disposed) this.onStatusChanged?.();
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
  private readonly lifecycle: FolderLifecycle;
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
        if (!this.disposed) this.onStatusChanged?.();
      },
    );
    this.lifecycle = new FolderLifecycle(
      this,
      this.session,
      this.registry,
      this.status,
      this.readme,
      this.passwords,
      this.metadataManager,
      this.batchProcessor,
      this.autoLockManager,
      this.format,
      encryptionService,
      fileService,
      this.telemetry,
      this.META_FILE_NAME,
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

  async reconcileFolderState(folder: TFolder) {
    return this.lifecycle.reconcileFolderState(folder);
  }
  async createEncryptedFolder(
    folder: TFolder,
    password: string,
    lockImmediately = false,
    options?: FolderProcessingOptions,
    passwordOptions?: CreateEncryptedFolderPasswordOptions,
  ): Promise<string> {
    return this.lifecycle.createEncryptedFolder(folder, password, lockImmediately, options, passwordOptions);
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
    return completed(await this.lifecycle.run(folder, secret, 'auto', options, derivationCache));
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
  createCredentialSession(folder: TFolder, mode: 'auto' | 'recovery' | 'reprocess') {
    const cache = this.createDerivationCache();
    let disposed = false;
    return {
      submit: async (secret: string, options?: FolderProcessingOptions) => {
        if (disposed) throw new Error('Prompt closed.');
        try {
          return await this.lifecycle.run(folder, secret, mode, options, cache);
        } finally {
          if (disposed) cache.clear();
        }
      },
      dispose: () => {
        disposed = true;
        cache.clear();
      },
    };
  }
  runFolderOperation(...args: Parameters<FolderLifecycle['run']>) {
    return this.lifecycle.run(...args);
  }
  async unlockFolder(
    folder: TFolder,
    secret: string,
    isRecovery = false,
    options?: FolderProcessingOptions,
    derivationCache?: KeyDerivationCache,
  ): Promise<boolean> {
    return completed(
      await this.lifecycle.run(folder, secret, isRecovery ? 'recovery' : 'password', options, derivationCache),
    );
  }
  async reprocessLockedFolder(
    folder: TFolder,
    secret: string,
    isRecovery = false,
    options?: FolderProcessingOptions,
    derivationCache?: KeyDerivationCache,
  ): Promise<boolean> {
    return completed(
      await this.lifecycle.run(
        folder,
        secret,
        isRecovery ? 'reprocess-recovery' : 'reprocess',
        options,
        derivationCache,
      ),
    );
  }
  async lockFolder(folder: TFolder, options?: FolderProcessingOptions, via: FolderLockVia = 'manual'): Promise<void> {
    return this.lifecycle.lockFolder(folder, options, via);
  }
  async lockAllFolders(options?: FolderProcessingOptions, via: FolderLockVia = 'manual'): Promise<void> {
    await this.lockTrackedFolders(undefined, options, via);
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
    this.status.invalidate(oldKey);
    this.status.invalidate(newKey);
    this.invalidateEncryptedParentCache();
  }

  removePath(path: string): void {
    const key = normalizePath(path);
    this.session.forget(key);
    this.autoLockManager.removePath(key);
    this.registry.encryptedFolders.delete(key);
    this.status.invalidate(key);
    this.invalidateEncryptedParentCache();
  }

  async removeEncryption(folder: TFolder, password?: string, isRecovery = false): Promise<boolean> {
    return this.lifecycle.removeEncryption(folder, password, isRecovery);
  }
}
