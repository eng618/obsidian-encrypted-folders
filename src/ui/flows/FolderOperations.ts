import type { App, TFolder } from 'obsidian';

import type { FolderService } from '../../services/FolderService';
import { runWithProcessingModal } from '../ProcessingRunner';
import { showNotice } from '../UIUtils';

export async function lockWithNotice(app: App, service: FolderService, folder: TFolder) {
  await runWithProcessingModal(app, 'Locking folder', (options) => service.lockFolder(folder, options));
  const { count, kind } = service.getFolderStatus(folder);
  if (kind === 'error') {
    showNotice('Could not verify folder protection. Rescan the vault.');
    return;
  }
  showNotice(
    count
      ? `Warning — ${count} unencrypted ${count === 1 ? 'file remains' : 'files remain'} in “${folder.path}”.`
      : 'Folder locked.',
  );
}
