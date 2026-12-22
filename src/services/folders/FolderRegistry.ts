import type { TFile, TFolder } from 'obsidian';
import { normalizePath } from 'obsidian';

import type { FileService } from '../FileService';
import type { MetadataManager } from '../MetadataManager';

export class FolderRegistry {
  constructor(
    private fileService: FileService,
    private metadataManager: MetadataManager,
    private debug: (message: string, data?: unknown) => void,
    private clearCommittedPreviousWraps: () => Promise<unknown>,
    private onStatusChanged: () => void,
  ) {}
  dispose() {
    if (this.syncDebounceTimer !== null) window.clearTimeout(this.syncDebounceTimer);
  }
  encryptedFolders: Set<string> = new Set();
  private syncDebounceTimer: number | null = null;
  private fullScanRequested = false;
  private lastFullScanAt = 0;
  private readonly FULL_SCAN_STALE_MS = 60_000;
  private encryptedParentCache: Map<string, TFolder | null> = new Map();
  private readonly META_FILE_NAME = 'obsidian-folder-meta.json';
  requestSyncFolders(reason = 'event', forceFullScan = false): void {
    if (this.syncDebounceTimer) {
      window.clearTimeout(this.syncDebounceTimer);
    }
    if (forceFullScan) {
      this.fullScanRequested = true;
    }

    this.syncDebounceTimer = window.setTimeout(() => {
      this.syncDebounceTimer = null;
      const forceFull = this.fullScanRequested;
      this.fullScanRequested = false;
      void this.syncFolders(4, 300, forceFull).catch((error: unknown) => {
        this.debug('syncFolders failed after request', { reason, error });
      });
    }, 1000);
  }

  toFolderKey(path: string): string {
    return normalizePath(path);
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => window.setTimeout(resolve, ms));
  }

  private async scanAdapterTree(basePath: string, discovered: Set<string>): Promise<void> {
    const result = await this.fileService.list(basePath);

    for (const filePath of result.files) {
      if (filePath.endsWith(`/${this.META_FILE_NAME}`)) {
        const folderPath = normalizePath(filePath.slice(0, -`/${this.META_FILE_NAME}`.length));
        discovered.add(this.toFolderKey(folderPath));
      }
    }

    for (const folderPath of result.folders) {
      await this.scanAdapterTree(folderPath, discovered);
    }
  }

  async syncFolders(retries = 3, retryDelayMs = 300, forceFullScan = false): Promise<void> {
    const discovered = new Set<string>();

    const indexedFiles = this.fileService.getFiles();
    for (const file of indexedFiles) {
      if (file.name === this.META_FILE_NAME) {
        discovered.add(this.toFolderKey(file.parent?.path ?? ''));
      }
    }

    // The adapter tree walk catches meta files the index hasn't picked up
    // yet (slow sync/index lag), but costs a request per folder. Run it on
    // structural events, when the index found nothing, or when the last
    // full scan is stale — not on every debounced event.
    const fullScanStale = Date.now() - this.lastFullScanAt > this.FULL_SCAN_STALE_MS;
    if (forceFullScan || fullScanStale || discovered.size === 0) {
      try {
        await this.scanAdapterTree('', discovered);
      } catch (error: unknown) {
        this.debug('adapter scan failed', error);
      }
      this.lastFullScanAt = Date.now();
    }

    this.encryptedFolders = new Set(Array.from(discovered).filter((value) => value.length > 0));
    this.encryptedParentCache.clear();

    if (this.encryptedFolders.size === 0 && retries > 1) {
      await this.sleep(retryDelayMs);
      await this.syncFolders(retries - 1, retryDelayMs, forceFullScan);
      return;
    }

    await this.clearCommittedPreviousWraps();

    this.onStatusChanged?.();
    this.debug('syncFolders complete', { discovered: this.encryptedFolders.size });
  }

  isEncryptedFolder(folder: TFolder): boolean {
    const folderKey = this.toFolderKey(folder.path);
    if (this.encryptedFolders.has(folderKey)) {
      return true;
    }

    const metaPath = this.metadataManager.getMetaPath(folder.path);
    const exists = this.fileService.exists(metaPath);

    if (exists) {
      this.encryptedFolders.add(folderKey);
      return true;
    }

    return false;
  }

  getEncryptedParent(file: TFile | TFolder): TFolder | null {
    const cacheKey = this.toFolderKey(file.path);
    const cached = this.encryptedParentCache.get(cacheKey);
    if (cached !== undefined) {
      return cached;
    }

    let parent = file.parent;
    while (parent) {
      const metaPath = this.metadataManager.getMetaPath(parent.path);
      if (this.fileService.getFile(metaPath)) {
        this.encryptedParentCache.set(cacheKey, parent);
        return parent;
      }
      parent = parent.parent;
    }
    this.encryptedParentCache.set(cacheKey, null);
    return null;
  }

  /**
   * Drops memoized encrypted-parent lookups. Called on any structural
   * vault change (create/delete/rename) and after internal mutations;
   * lookups between structural events are pure reads.
   */
  invalidateEncryptedParentCache(): void {
    this.encryptedParentCache.clear();
  }

  isInsideEncryptedFolder(file: TFile | TFolder): boolean {
    return this.getEncryptedParent(file) !== null;
  }
}
