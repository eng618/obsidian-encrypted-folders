import type { App, Menu, TFolder } from 'obsidian';

import { plaintextLabel } from '../../models/FolderStatus';
import type { FolderPasswordKind } from '../../models/PasswordManagement';
import { describePasswordKind } from '../../models/PasswordManagement';
import type { EncryptedFoldersSettings } from '../../models/Settings';
import type { FolderService } from '../../services/FolderService';
import { isAbortError } from '../../utils/abort';
import { PasswordPromptSession } from '../flows/PasswordPromptSession';
import { PasswordModal } from '../PasswordModal';
import { runWithProcessingModal } from '../ProcessingRunner';
import { RecoveryKeyModal } from '../RecoveryKeyModal';
import { RemovalModal } from '../RemovalModal';
import { showNotice } from '../UIUtils';
import { registerPasswordManagementItems } from './PasswordMenuHandler';

export interface FolderMenuDeps {
  app: App;
  folderService: FolderService;
  getSettings: () => EncryptedFoldersSettings;
  encryptPending: (folder: TFolder) => void;
  lockFolderWithProgress: (folder: TFolder) => Promise<void>;
}

export function registerFolderMenu(menu: Menu, folder: TFolder, deps: FolderMenuDeps): void {
  const { folderService } = deps;
  const status = folderService.getFolderStatus(folder);
  if (status.kind === 'processing') return;
  const isEncrypted = status.kind !== 'unencrypted';

  if (isEncrypted) {
    registerEncryptedMenu(menu, folder, deps);
    return;
  }

  if (folderService.isInsideEncryptedFolder(folder)) {
    return;
  }

  menu.addItem((item) => {
    item
      .setTitle('Encrypt folder')
      .setIcon('lock')
      .onClick(() => {
        const masterAvailable = folderService.hasMasterPassword();
        new PasswordModal(
          deps.app,
          'Encrypt folder',
          async (password, lockImmediately, label, kind) => {
            const selectedKind: FolderPasswordKind = kind ?? 'custom';
            if (selectedKind === 'master') {
              const valid = await folderService.verifyMasterPassword(password);
              if (!valid) {
                return false;
              }
              const masterRecoveryKey = await folderService.unwrapMasterRecoveryKey(password);
              await (lockImmediately
                ? runWithProcessingModal(deps.app, 'Encrypting folder', (options) =>
                    folderService.createEncryptedFolder(folder, password, lockImmediately, options, {
                      kind: 'master',
                      masterRecoveryKey,
                    }),
                  )
                : folderService.createEncryptedFolder(folder, password, lockImmediately, undefined, {
                    kind: 'master',
                    masterRecoveryKey,
                  }));
              showNotice(
                lockImmediately
                  ? 'Folder set up with your master password. Your master recovery key covers it.'
                  : 'Folder set up with your master password. Files remain readable until you lock it.',
              );
              return true;
            }
            const recoveryKey = lockImmediately
              ? await runWithProcessingModal(deps.app, 'Encrypting folder', (options) =>
                  folderService.createEncryptedFolder(folder, password, lockImmediately, options, {
                    kind: 'custom',
                    label,
                  }),
                )
              : await folderService.createEncryptedFolder(folder, password, lockImmediately, undefined, {
                  kind: 'custom',
                  label,
                });
            new RecoveryKeyModal(deps.app, recoveryKey).open();

            if (lockImmediately) {
              showNotice(
                folderService.getFolderStatus(folder).count
                  ? 'Some files remain unencrypted. Use the folder menu to encrypt them.'
                  : 'Folder encrypted and locked.',
              );
            } else {
              showNotice('Folder set up. Files remain readable until you lock it.');
            }
            return true;
          },
          true,
          deps.getSettings().maxPasswordAttempts,
          {
            kindToggle: { masterAvailable, defaultKind: masterAvailable ? 'master' : 'custom' },
            labelField: 'required',
          },
        ).open();
      });
  });
}

function registerEncryptedMenu(menu: Menu, folder: TFolder, deps: FolderMenuDeps): void {
  const { app, folderService } = deps;

  if (folderService.getFolderStatus(folder).kind === 'unlocked') {
    menu.addItem((item) => {
      item
        .setTitle('Lock folder')
        .setIcon('lock')
        .onClick(() => {
          void deps.lockFolderWithProgress(folder).catch((error: unknown) => {
            if (isAbortError(error)) {
              return;
            }
            throw error;
          });
        });
    });
  } else {
    const { count } = folderService.getFolderStatus(folder);
    if (count) {
      menu.addItem((item) =>
        item
          .setTitle(`Encrypt ${plaintextLabel(count)}…`)
          .setIcon('shield-alert')
          .onClick(() => deps.encryptPending(folder)),
      );
    }
    menu.addItem((item) => {
      item
        .setTitle('Unlock folder')
        .setIcon('unlock')
        .onClick(() => {
          void (async () => {
            const metadata = await folderService.readFolderMetadata(folder);
            const kind = folderService.getFolderPasswordKind(metadata ?? undefined);
            const badge = metadata ? describePasswordKind(kind, metadata.passwordLabel) : undefined;
            const helper = metadata
              ? kind === 'master'
                ? `"${folder.name}" uses your master password. Enter it to unlock. Your master recovery key also works here.`
                : metadata.passwordLabel
                  ? `"${folder.name}" uses the custom password "${metadata.passwordLabel}". It does not use the master password.`
                  : `"${folder.name}" uses a custom password. It does not use the master password.`
              : undefined;
            new PasswordPromptSession(folderService, app, folder, 'auto')
              .create('Unlock folder', deps.getSettings().maxPasswordAttempts, { badge, helperText: helper })
              .open();
          })();
        });
    });

    menu.addItem((item) => {
      item
        .setTitle('Unlock with recovery key')
        .setIcon('key')
        .onClick(() => {
          void (async () => {
            const metadata = await folderService.readFolderMetadata(folder);
            const kind = folderService.getFolderPasswordKind(metadata ?? undefined);
            const badge = kind === 'master' ? 'Master recovery key' : 'Folder recovery key';
            new PasswordPromptSession(folderService, app, folder, 'recovery')
              .create('Enter recovery key', deps.getSettings().maxPasswordAttempts, { badge })
              .open();
          })();
        });
    });
  }

  registerPasswordManagementItems(menu, folder, deps);

  menu.addSeparator();
  menu.addItem((item) => {
    item
      .setTitle('Permanently decrypt folder')
      .setIcon('trash-2')
      .onClick(() => {
        void (async () => {
          const metadata = await folderService.readFolderMetadata(folder);
          const badge = metadata
            ? describePasswordKind(folderService.getFolderPasswordKind(metadata), metadata.passwordLabel)
            : undefined;
          const isLocked = !folderService.isUnlocked(folder);
          new RemovalModal(
            app,
            isLocked,
            folder.path,
            async (password) => {
              try {
                const success = await folderService.removeEncryption(folder, password);
                if (success) {
                  showNotice('Encryption removed. Folder is now plaintext.');
                } else if (isLocked) {
                  showNotice('Incorrect password.');
                }
              } catch (e) {
                showNotice(`Removal failed: ${e instanceof Error ? e.message : 'An unexpected error occurred'}`);
              }
            },
            badge,
          ).open();
        })();
      });
  });
}
