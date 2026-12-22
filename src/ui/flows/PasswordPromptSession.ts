import type { App, TFolder } from 'obsidian';

import type { FolderService } from '../../services/FolderService';
import { PasswordModal, type PasswordModalOptions } from '../PasswordModal';
import { runWithProcessingModal } from '../ProcessingRunner';
import { showNotice } from '../UIUtils';

const errors = {
  'metadata-unavailable': 'Folder metadata is unavailable. Wait for sync or rescan the vault.',
  'sync-incomplete': 'Encrypted files are still syncing. Wait and try again.',
  conflict: 'A folder operation is already in progress.',
  cancelled: 'Operation cancelled.',
  failed: 'Could not finish the operation. Check folder access and try again.',
};

export class PasswordPromptSession {
  constructor(
    private service: FolderService,
    private app: App,
    private folder: TFolder,
    private mode: 'auto' | 'recovery' | 'reprocess',
  ) {}
  create(title: string, maxAttempts: number, options: PasswordModalOptions, guard?: () => boolean, done?: () => void) {
    const credentials = this.service.createCredentialSession(this.folder, this.mode);
    const reprocess = this.mode === 'reprocess';
    return new PasswordModal(
      this.app,
      title,
      async (secret) => {
        if (guard && !guard()) return true;
        const result = await runWithProcessingModal(
          this.app,
          reprocess ? 'Encrypting new files' : 'Unlocking folder',
          (processing) => credentials.submit(secret, processing),
        );
        if (result.kind === 'incorrect-credentials') return false;
        if (result.kind === 'partial') {
          showNotice(
            reprocess
              ? 'Some files remain unencrypted. Check the folder menu.'
              : `${result.remaining} encrypted files could not be restored. Keep them for recovery.`,
          );
        } else if (result.kind !== 'complete') throw new Error(errors[result.kind]);
        done?.();
        return true;
      },
      false,
      maxAttempts,
      {
        ...options,
        credentialLabel: this.mode === 'recovery' ? 'Recovery key' : undefined,
        onDispose: () => {
          credentials.dispose();
          options.onDispose?.();
        },
      },
    );
  }
}
