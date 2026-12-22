import type { TFolder } from 'obsidian';
import { normalizePath } from 'obsidian';

export class FolderSession {
  constructor(private onStatusChanged: (path: string) => void) {}
  has(path: string) {
    return this.unlockedFolders.has(path);
  }
  paths() {
    return [...this.unlockedFolders.keys()];
  }
  unlock(path: string, key: CryptoKey) {
    this.unlockedFolders.set(path, key);
  }
  keyForLock(path: string) {
    return this.unlockedFolders.get(path);
  }
  forget(path: string) {
    this.unlockedFolders.delete(path);
  }

  updatePath(from: string, to: string) {
    if (from === to) return;
    const operation = this.transitioning.get(from);
    if (operation) {
      this.transitioning.delete(from);
      this.transitioning.set(to, operation);
    }
    const key = this.unlockedFolders.get(from);
    if (key) {
      this.unlock(to, key);
      this.forget(from);
    }
  }
  /**
   * In-memory master keys for unlocked folders. Keys are non-extractable
   * (see importKey with extractable:false), so dropping
   * the Map entry purges the only reachable handle — there is intentionally
   * no accessor exposing raw key material outside this service. Entries are
   * removed on lock, removeEncryption, updatePath/removePath, and lockAll.
   */
  private unlockedFolders: Map<string, CryptoKey> = new Map();
  private readonly transitioning = new Map<string, TFolder>();
  private readonly transitionListeners = new Set<(folder: TFolder) => void>();
  onFolderTransition(listener: (folder: TFolder) => void): () => void {
    this.transitionListeners.add(listener);
    return () => this.transitionListeners.delete(listener);
  }

  isTransitioning(folder: TFolder): boolean {
    return this.transitioning.has(normalizePath(folder.path));
  }

  beginTransition(folder: TFolder, reprocessing = false): () => void {
    const key = normalizePath(folder.path);
    if (this.transitioning.has(key)) {
      throw new Error('A folder operation is already in progress.');
    }
    this.transitioning.set(key, folder);
    try {
      // Reprocessing owns the active password dialog until its submission finishes.
      if (!reprocessing) {
        for (const listener of this.transitionListeners) listener(folder);
      }
    } catch (error) {
      this.transitioning.delete(key);
      throw error;
    }
    return () => {
      for (const [path, active] of this.transitioning) if (active === folder) this.transitioning.delete(path);
      this.onStatusChanged(folder.path);
    };
  }
}
