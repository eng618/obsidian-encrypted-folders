import { normalizePath, type TFolder } from 'obsidian';

import type { FolderStatus } from '../../models/FolderStatus';
import type { BatchProcessor } from '../BatchProcessor';
import type { FolderService } from '../FolderService';

export class FolderStatusService {
  private readonly cache = new Map<string, FolderStatus>();
  constructor(
    private state: Pick<FolderService, 'isEncryptedFolder' | 'isUnlocked' | 'isTransitioning'>,
    private batch: Pick<BatchProcessor, 'collectPlaintextFiles'>,
  ) {}
  invalidate(path?: string) {
    if (path === undefined) {
      this.cache.clear();
      return;
    }
    const key = normalizePath(path);
    for (const cached of this.cache.keys())
      if (key === cached || key.startsWith(cached + '/') || cached.startsWith(key + '/')) this.cache.delete(cached);
  }
  markError(folder: TFolder) {
    this.cache.set(normalizePath(folder.path), { kind: 'error', count: 0 });
  }
  get(folder: TFolder): FolderStatus {
    const key = normalizePath(folder.path);
    if (this.state.isTransitioning(folder)) return { kind: 'processing', count: 0 };
    if (this.state.isUnlocked(folder)) return { kind: 'unlocked', count: 0 };
    const cached = this.cache.get(key);
    if (cached) return cached;
    try {
      if (!this.state.isEncryptedFolder(folder)) return { kind: 'unencrypted', count: 0 };
      const count = this.batch.collectPlaintextFiles(folder).length;
      const result: FolderStatus = count ? { kind: 'partially-encrypted', count } : { kind: 'locked', count: 0 };
      this.cache.set(key, result);
      return result;
    } catch {
      this.markError(folder);
      return { kind: 'error', count: 0 };
    }
  }
}
