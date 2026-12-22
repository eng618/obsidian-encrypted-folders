import type { Menu, TFolder } from 'obsidian';

import { describePasswordKind } from '../../models/PasswordManagement';
import { PasswordModal } from '../PasswordModal';
import { RecoveryKeyModal } from '../RecoveryKeyModal';
import { showNotice } from '../UIUtils';
import type { FolderMenuDeps } from './FolderMenuHandler';
export function registerPasswordManagementItems(menu: Menu, folder: TFolder, deps: FolderMenuDeps): void {
  const { app, folderService } = deps;

  menu.addSeparator();
  menu.addItem((item) => {
    item
      .setTitle('Password: switch to master…')
      .setIcon('key-round')
      .onClick(() => {
        void (async () => {
          const metadata = await folderService.readFolderMetadata(folder);
          if (folderService.getFolderPasswordKind(metadata) === 'master') {
            showNotice('This folder already uses the master password.');
            return;
          }
          if (!folderService.hasMasterPassword()) {
            showNotice('Set up a master password in settings first.');
            return;
          }
          // Step 1: prove ownership with whichever secret the user has.
          new PasswordModal(
            app,
            'Verify current password',
            async (currentSecret) => {
              const ok = await folderService.verifyFolderSecret(folder, currentSecret);
              if (!ok) {
                return false;
              }
              openMasterEntry(folder, deps, currentSecret);
              return true;
            },
            false,
            deps.getSettings().maxPasswordAttempts,
            {
              badge: describePasswordKind('custom', metadata?.passwordLabel),
              helperText: 'Enter the current custom password (or its recovery key) for this folder.',
            },
          ).open();
        })();
      });
  });

  menu.addItem((item) => {
    item
      .setTitle('Password: switch to custom…')
      .setIcon('pencil')
      .onClick(() => {
        void (async () => {
          const metadata = await folderService.readFolderMetadata(folder);
          if (folderService.getFolderPasswordKind(metadata) !== 'master') {
            showNotice('This folder already uses a custom password.');
            return;
          }
          // Step 1: prove knowledge of the master password.
          new PasswordModal(
            app,
            'Verify master password',
            async (masterPassword) => {
              const valid = await folderService.verifyMasterPassword(masterPassword);
              if (!valid) {
                return false;
              }
              openCustomEntry(folder, deps, masterPassword);
              return true;
            },
            false,
            deps.getSettings().maxPasswordAttempts,
            { badge: 'Master password' },
          ).open();
        })();
      });
  });

  menu.addItem((item) => {
    item
      .setTitle('Password: change custom password…')
      .setIcon('refresh-cw')
      .onClick(() => {
        void (async () => {
          const metadata = await folderService.readFolderMetadata(folder);
          if (folderService.getFolderPasswordKind(metadata) !== 'custom') {
            showNotice('This folder uses the master password. Switch to custom first to set a unique password.');
            return;
          }
          new PasswordModal(
            app,
            'Verify current password',
            async (currentSecret) => {
              const ok = await folderService.verifyFolderSecret(folder, currentSecret);
              if (!ok) {
                return false;
              }
              openNewCustomPassword(folder, deps, currentSecret);
              return true;
            },
            false,
            deps.getSettings().maxPasswordAttempts,
            { badge: describePasswordKind('custom', metadata?.passwordLabel) },
          ).open();
        })();
      });
  });

  menu.addItem((item) => {
    item
      .setTitle('Password: rename title…')
      .setIcon('tag')
      .onClick(() => {
        void (async () => {
          const metadata = await folderService.readFolderMetadata(folder);
          if (folderService.getFolderPasswordKind(metadata) !== 'custom') {
            showNotice('Only custom passwords have titles.');
            return;
          }
          const openLabelModal = (verifiedSecret?: string) => {
            new PasswordModal(
              app,
              'Rename password title',
              async (_password, _lock, label) => {
                try {
                  await folderService.relabelFolder(folder, label ?? '', verifiedSecret);
                  showNotice('Password title updated.');
                  return true;
                } catch (e) {
                  throw e instanceof Error ? e : new Error(String(e));
                }
              },
              false,
              deps.getSettings().maxPasswordAttempts,
              {
                badge: metadata?.passwordLabel ? `Custom password — "${metadata.passwordLabel}"` : 'Custom password',
                labelField: 'required',
                initialLabel: metadata?.passwordLabel ?? '',
                hidePasswordField: true,
              },
            ).open();
          };
          if (folderService.getFolderStatus(folder).kind === 'unlocked') {
            openLabelModal();
            return;
          }
          new PasswordModal(
            app,
            'Verify to rename title',
            async (password) => {
              const ok = await folderService.verifyFolderSecret(folder, password);
              if (!ok) {
                return false;
              }
              openLabelModal(password);
              return true;
            },
            false,
            deps.getSettings().maxPasswordAttempts,
            { badge: describePasswordKind('custom', metadata?.passwordLabel) },
          ).open();
        })();
      });
  });
}

function openMasterEntry(folder: TFolder, deps: FolderMenuDeps, currentSecret: string): void {
  const { app, folderService } = deps;
  new PasswordModal(
    app,
    'Switch to master password',
    async (masterPassword) => {
      try {
        await folderService.convertToMaster(folder, currentSecret, masterPassword);
        showNotice('Folder now uses the master password. The old custom password and its recovery key no longer work.');
        return true;
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        if (/Incorrect master password|Authentication failed/i.test(message)) {
          return false;
        }
        throw e instanceof Error ? e : new Error(String(e));
      }
    },
    false,
    deps.getSettings().maxPasswordAttempts,
    {
      badge: 'Master password',
      helperText: 'Enter your master password to protect this folder going forward.',
    },
  ).open();
}

function openCustomEntry(folder: TFolder, deps: FolderMenuDeps, masterPassword: string): void {
  const { app, folderService } = deps;
  new PasswordModal(
    app,
    'New custom password',
    async (newPassword, _lock, label) => {
      try {
        const recoveryKey = await folderService.convertToCustom(folder, masterPassword, newPassword, label ?? '');
        new RecoveryKeyModal(app, recoveryKey).open();
        showNotice('Folder now uses a custom password. Save the new recovery key.');
        return true;
      } catch (e) {
        throw e instanceof Error ? e : new Error(String(e));
      }
    },
    false,
    deps.getSettings().maxPasswordAttempts,
    {
      badge: 'Custom password',
      helperText: 'This folder will stop using the master password. Give it a title you will recognize.',
      labelField: 'required',
    },
  ).open();
}

function openNewCustomPassword(folder: TFolder, deps: FolderMenuDeps, currentSecret: string): void {
  const { app, folderService } = deps;
  new PasswordModal(
    app,
    'New custom password',
    async (newPassword) => {
      try {
        const recoveryKey = await folderService.changeCustomPassword(folder, currentSecret, newPassword);
        new RecoveryKeyModal(app, recoveryKey).open();
        showNotice('Custom password changed. Save the new recovery key — the old one no longer works.');
        return true;
      } catch (e) {
        throw e instanceof Error ? e : new Error(String(e));
      }
    },
    false,
    deps.getSettings().maxPasswordAttempts,
    { badge: 'Custom password' },
  ).open();
}
