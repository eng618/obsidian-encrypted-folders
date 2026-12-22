import type { App, SettingDefinitionItem } from 'obsidian';
import { PluginSettingTab } from 'obsidian';

import type EncryptedFoldersPlugin from '../../../main';
import type { FolderPasswordSummary } from '../../services/FolderService';
import { PasswordModal } from '../PasswordModal';
import { RecoveryKeyModal } from '../RecoveryKeyModal';
import { showNotice } from '../UIUtils';
import { passwordSettings } from './PasswordSettings';
import { securitySettings } from './SecuritySettings';

type SettingsKey =
  | 'autoLockOnBackground'
  | 'autoLockIdleMinutes'
  | 'autoLockWarningSeconds'
  | 'debugLogging'
  | 'maxPasswordAttempts'
  | 'telemetryEnabled';

export class EncryptedFoldersSettingTab extends PluginSettingTab {
  plugin: EncryptedFoldersPlugin;

  constructor(app: App, plugin: EncryptedFoldersPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  getSettingDefinitions(): SettingDefinitionItem[] {
    return [
      ...passwordSettings(this.plugin, () => this.cachedFolderSummaries, {
        openMasterSetup: () => this.openMasterSetup(),
        openMasterChange: () => this.openMasterChange(),
        openMasterRemove: () => this.openMasterRemove(),
        refreshFolderSummaries: () => this.refreshFolderSummaries(),
      }),
      ...securitySettings(this.plugin, {
        lockAllFolders: () => this.lockAllFolders(),
        runEncryptedFolderScan: () => this.runEncryptedFolderScan(),
      }),
    ];
  }

  getControlValue(key: string): unknown {
    return this.plugin.settings[key as SettingsKey];
  }

  async setControlValue(key: string, value: unknown): Promise<void> {
    const settingsKey = key as SettingsKey;
    switch (settingsKey) {
      case 'autoLockOnBackground':
        this.plugin.settings.autoLockOnBackground = value === true;
        break;
      case 'autoLockIdleMinutes':
        this.plugin.settings.autoLockIdleMinutes = this.clampInt(value, 0, 0);
        break;
      case 'autoLockWarningSeconds':
        this.plugin.settings.autoLockWarningSeconds = this.clampInt(value, 0, 60);
        break;
      case 'debugLogging':
        this.plugin.settings.debugLogging = value === true;
        break;
      case 'maxPasswordAttempts':
        this.plugin.settings.maxPasswordAttempts = this.clampInt(value, 1, 5);
        break;
      case 'telemetryEnabled':
        this.plugin.settings.telemetryEnabled = value === true;
        break;
    }
    await this.plugin.saveSettings();
  }

  private clampInt(value: unknown, min: number, fallback: number): number {
    const parsed = typeof value === 'number' ? Math.floor(value) : Number.parseInt(String(value), 10);
    if (!Number.isFinite(parsed)) {
      return fallback;
    }
    return Math.max(min, parsed);
  }

  private async lockAllFolders(): Promise<void> {
    await this.plugin.lockAllFoldersWithProgress();
    this.update();
    const remaining = this.plugin.folderService.getFoldersWithPlaintext().reduce((sum, item) => sum + item.count, 0);
    showNotice(
      remaining
        ? `Warning — ${remaining} unencrypted ${remaining === 1 ? 'file remains' : 'files remain'}. Use the flagged folder menu to encrypt them.`
        : 'All unlocked folders have been locked.',
    );
  }

  private async runEncryptedFolderScan(): Promise<void> {
    await this.plugin.folderService.syncFolders(3, 300, true);
    this.update();
    showNotice('Encrypted folder scan complete.');
  }

  private cachedFolderSummaries: FolderPasswordSummary[] = [];

  private async refreshFolderSummaries(): Promise<void> {
    try {
      this.cachedFolderSummaries = await this.plugin.folderService.listFolderPasswordKinds();
    } catch {
      this.cachedFolderSummaries = [];
    }
    this.update();
    showNotice('Folder list refreshed.');
  }

  private openMasterSetup(): void {
    new PasswordModal(
      this.app,
      'Set up master password',
      async (password) => {
        try {
          const recoveryKey = await this.plugin.folderService.setupMasterPassword(password);
          new RecoveryKeyModal(this.app, recoveryKey).open();
          this.update();
          showNotice('Master password set. New folders will use it by default.');
          return true;
        } catch (e) {
          throw e instanceof Error ? e : new Error(String(e));
        }
      },
      false,
      this.plugin.settings.maxPasswordAttempts,
      {
        badge: 'Master password',
        helperText:
          'This becomes the default password for folders. You will receive one recovery key for all master folders.',
      },
    ).open();
  }

  private openMasterChange(): void {
    new PasswordModal(
      this.app,
      'Verify current master password',
      async (oldPassword) => {
        const valid = await this.plugin.folderService.verifyMasterPassword(oldPassword);
        if (!valid) {
          return false;
        }
        new PasswordModal(
          this.app,
          'New master password',
          async (newPassword) => {
            try {
              const { rotated, total, previousWrapsRemaining } = await this.plugin.folderService.changeMasterPassword(
                oldPassword,
                newPassword,
              );
              this.update();
              const changed =
                total === 0
                  ? 'Master password changed.'
                  : `Master password changed. ${rotated} of ${total} folders re-wrapped.`;
              showNotice(
                previousWrapsRemaining > 0
                  ? `${changed} Backup wraps remain and will be cleared on the next folder sync.`
                  : changed,
              );
              return true;
            } catch (e) {
              throw e instanceof Error ? e : new Error(String(e));
            }
          },
          false,
          this.plugin.settings.maxPasswordAttempts,
          { badge: 'Master password' },
        ).open();
        return true;
      },
      false,
      this.plugin.settings.maxPasswordAttempts,
      { badge: 'Master password' },
    ).open();
  }

  private openMasterRemove(): void {
    new PasswordModal(
      this.app,
      'Verify to remove master password',
      async (password) => {
        try {
          await this.plugin.folderService.removeMasterPassword(password);
          this.update();
          showNotice('Master password removed.');
          return true;
        } catch (e) {
          const message = e instanceof Error ? e.message : String(e);
          if (/Incorrect master password|Authentication failed/i.test(message)) {
            return false;
          }
          showNotice(message);
          return true;
        }
      },
      false,
      this.plugin.settings.maxPasswordAttempts,
      { badge: 'Master password' },
    ).open();
  }
}
