import type { App, TFile, TFolder } from 'obsidian';

import type { FolderService } from '../../services/FolderService';
import type { PasswordModal } from '../PasswordModal';
import { showNotice } from '../UIUtils';
import { PasswordPromptSession } from './PasswordPromptSession';

export class LockedFolderReprocessCoordinator {
  private readonly delayMs = 500;
  private readonly timers = new Map<TFolder, number>();
  private readonly prompts = new Map<TFolder, PasswordModal>();
  // Object identity follows a rename, but a replacement at the same path is new.
  private readonly dismissed = new WeakMap<TFolder, WeakSet<TFile>>();
  private readonly unsubscribe: () => void;
  private disposed = false;

  constructor(
    private app: App,
    private folderService: FolderService,
    private getMaxPasswordAttempts: () => number,
  ) {
    this.unsubscribe = folderService.onFolderTransition((folder) => this.reset(folder));
  }

  queueForItem(item: TFile | TFolder): void {
    if (this.disposed) return;
    const folder = this.folderService.findLockedEncryptedParentWithPlaintext(item);
    if (!folder || this.prompts.has(folder)) return;

    window.clearTimeout(this.timers.get(folder));
    const timer = window.setTimeout(() => {
      this.timers.delete(folder);
      this.prompt(folder);
    }, this.delayMs);
    this.timers.set(folder, timer);
  }

  reset(folder: TFolder): void {
    window.clearTimeout(this.timers.get(folder));
    this.timers.delete(folder);
    this.dismissed.delete(folder);
    const modal = this.prompts.get(folder);
    this.prompts.delete(folder);
    modal?.close();
  }

  dispose(): void {
    this.disposed = true;
    this.unsubscribe();
    for (const folder of this.timers.keys()) this.reset(folder);
    for (const folder of this.prompts.keys()) this.reset(folder);
  }

  private pendingFiles(folder: TFolder): TFile[] {
    if (this.app.vault.getAbstractFileByPath(folder.path) !== folder || this.folderService.isTransitioning(folder)) {
      return [];
    }
    const dismissed = this.dismissed.get(folder);
    return this.folderService.getPlaintextFilesInLockedFolder(folder).filter((file) => !dismissed?.has(file));
  }

  encryptPending(folder: TFolder): void {
    if (this.disposed || this.prompts.has(folder)) return;
    this.reset(folder);
    this.prompt(folder);
  }

  private prompt(folder: TFolder): void {
    if (!this.pendingFiles(folder).length || this.prompts.has(folder)) return;
    // Submission processes every eligible file, including previous dismissals.
    const files = this.folderService.getPlaintextFilesInLockedFolder(folder);
    const count = files.length;
    const subject = count === 1 ? '1 file is' : `${count} files are`;

    let completed = false;
    const session = new PasswordPromptSession(this.folderService, this.app, folder, 'reprocess');
    const modal: PasswordModal = session.create(
      `${subject} unencrypted`,
      this.getMaxPasswordAttempts(),
      {
        helperText: `Anyone with access to “${folder.path}” can read ${count === 1 ? 'this file' : 'these files'} without a password. Dismissing this prompt leaves ${count === 1 ? 'it' : 'them'} unencrypted. Existing encrypted files stay protected.`,
        dismissLabel: 'Leave unencrypted',
        submitLabel: count === 1 ? 'Encrypt file' : 'Encrypt files',
        onDispose: () => {
          if (this.prompts.get(folder) !== modal) return;
          this.prompts.delete(folder);
          if (!completed) {
            const dismissed = this.dismissed.get(folder) ?? new WeakSet<TFile>();
            for (const file of files) dismissed.add(file);
            this.dismissed.set(folder, dismissed);
          }
          // An unrelated file may have arrived while the dialog was open.
          if (this.pendingFiles(folder).length) this.queueForItem(folder);
        },
      },
      () => {
        if (this.prompts.get(folder) !== modal || !this.pendingFiles(folder).length) {
          completed = true;
          return false;
        }
        return true;
      },
      () => {
        if (this.prompts.get(folder) !== modal) return;
        completed = true;
        this.dismissed.delete(folder);
        if (!this.pendingFiles(folder).length) showNotice('Files encrypted. Folder remains locked.');
      },
    );
    this.prompts.set(folder, modal);
    modal.open();
  }
}
