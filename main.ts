import { Platform, Plugin } from 'obsidian';

import { registerEventSubscriptions } from './src/events/EventSubscriptions';
import type { EncryptedFoldersSettings } from './src/models/Settings';
import { DEFAULT_SETTINGS, ensureTelemetryId, sanitizeSettings } from './src/models/Settings';
import { EncryptionService } from './src/services/EncryptionService';
import { FileService } from './src/services/FileService';
import type { FolderProcessingOptions } from './src/services/FolderService';
import { FolderService } from './src/services/FolderService';
import { TelemetryService, telemetryDevice, telemetryOs } from './src/services/TelemetryService';
import { observeExplorer, scheduleExplorerIndicators, updateExplorerIndicators } from './src/ui/ExplorerIndicators';
import { LockedFolderReprocessCoordinator } from './src/ui/flows/LockedFolderReprocessCoordinator';
import { IdleLockController } from './src/ui/IdleLockController';
import { runWithProcessingModal } from './src/ui/ProcessingRunner';
import { EncryptedFoldersSettingTab } from './src/ui/SettingsTab';
import { showNotice } from './src/ui/UIUtils';

export type { EncryptedFoldersSettings };

export default class EncryptedFoldersPlugin extends Plugin {
  settings: EncryptedFoldersSettings = DEFAULT_SETTINGS;
  // Assigned in onload, which is the plugin lifecycle constructor.
  encryptionService!: EncryptionService;
  fileService!: FileService;
  folderService!: FolderService;
  reprocessCoordinator!: LockedFolderReprocessCoordinator;
  idleLockController!: IdleLockController;
  telemetryService!: TelemetryService;

  async onload() {
    await this.loadSettings();

    if (!this.settings.telemetryId) {
      ensureTelemetryId(this.settings);
      await this.saveData(this.settings);
    }

    const platform = {
      isIosApp: Platform.isIosApp,
      isAndroidApp: Platform.isAndroidApp,
      isWin: Platform.isWin,
      isLinux: Platform.isLinux,
      isMacOS: Platform.isMacOS,
      isMobile: Platform.isMobile,
    };
    this.telemetryService = new TelemetryService(
      () => this.settings.telemetryEnabled,
      () => ensureTelemetryId(this.settings),
      () => ({
        pluginVersion: this.manifest.version,
        os: telemetryOs(platform),
        device: telemetryDevice(platform),
        platform: platform.isMobile ? 'mobile' : 'desktop',
      }),
      { getDebugLogging: () => this.settings.debugLogging },
    );

    this.encryptionService = new EncryptionService();
    this.fileService = new FileService(this.app.vault, async (file) => {
      await this.app.fileManager.trashFile(file);
    });
    this.folderService = new FolderService(this.encryptionService, this.fileService, this.app, {
      onStatusChanged: () => scheduleExplorerIndicators(this.app, this.folderService),
      telemetry: this.telemetryService,
      masterPasswordStore: {
        load: () => this.settings.masterPassword ?? null,
        save: async (record) => {
          this.settings.masterPassword = record;
          await this.saveData(this.settings);
        },
      },
    });
    this.folderService.setDebugLogging(this.settings.debugLogging);
    this.folderService.setAutoLockSettings({
      idleMinutes: this.settings.autoLockIdleMinutes,
      lockOnBackground: this.settings.autoLockOnBackground,
    });
    await this.folderService.syncFolders();
    this.app.workspace.onLayoutReady(() => this.register(observeExplorer(this.app, this.folderService)));

    this.reprocessCoordinator = new LockedFolderReprocessCoordinator(
      this.app,
      this.folderService,
      () => this.settings.maxPasswordAttempts,
    );

    this.idleLockController = new IdleLockController(this.app, this.folderService, () =>
      this.getIdleLockWarningSeconds(),
    );
    this.idleLockController.attachStatusBar(this.addStatusBarItem());

    registerEventSubscriptions({
      plugin: this,
      recordActiveFolderActivity: () => this.idleLockController.recordActiveFolderActivity(),
      handleVisibilityChange: (isHidden) => this.handleVisibilityChange(isHidden),
      handleIdleAutoLock: () => this.handleIdleAutoLock(),
    });

    this.idleLockController.startInterval((id) => this.registerInterval(id));

    this.addSettingTab(new EncryptedFoldersSettingTab(this.app, this));

    this.telemetryService.trackEvent('plugin_loaded', {});
    await this.maybeShowTelemetryNotice();
  }

  async handleVisibilityChange(isHidden: boolean): Promise<void> {
    await this.idleLockController.handleVisibilityChange(isHidden);
  }

  async handleIdleAutoLock(): Promise<void> {
    await this.idleLockController.handleIdleAutoLock();
  }

  async runLockFolder(folder: Parameters<FolderService['lockFolder']>[0]): Promise<void> {
    await runWithProcessingModal(this.app, 'Locking folder', (options) =>
      this.folderService.lockFolder(folder, options),
    );
    const count = this.folderService.getPlaintextFilesInLockedFolder(folder).length;
    showNotice(
      count
        ? `Warning — ${count} unencrypted ${count === 1 ? 'file remains' : 'files remain'} in “${folder.path}”.`
        : 'Folder locked.',
    );
  }

  async lockFolderWithProgress(
    folder: Parameters<FolderService['lockFolder']>[0],
    options?: FolderProcessingOptions,
  ): Promise<void> {
    if (options) {
      await this.folderService.lockFolder(folder, options);
      return;
    }
    await this.runLockFolder(folder);
  }

  async lockAllFoldersWithProgress(): Promise<void> {
    await runWithProcessingModal(this.app, 'Locking all folders', (options) =>
      this.folderService.lockAllFolders(options),
    );
  }

  refreshExplorerIndicators(): void {
    updateExplorerIndicators(this.app, this.folderService);
  }

  private getIdleLockWarningSeconds(): number {
    const value = this.settings.autoLockWarningSeconds;
    return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
  }

  private async maybeShowTelemetryNotice(): Promise<void> {
    if (this.settings.telemetryNoticeSeen) {
      return;
    }
    this.settings.telemetryNoticeSeen = true;
    await this.saveData(this.settings);
    showNotice(
      'Anonymous usage statistics are collected to improve this plugin. No vault paths, filenames, or contents are ever collected. You can opt out in the plugin settings.',
      12000,
    );
  }

  onunload() {
    this.folderService.dispose();
    this.telemetryService?.trackEvent('plugin_unloaded', {});
    this.reprocessCoordinator?.dispose();
    void this.folderService.lockAllFolders(undefined, 'unload');
  }

  async loadSettings() {
    const loaded = (await this.loadData()) as Partial<EncryptedFoldersSettings> | null;
    this.settings = sanitizeSettings(loaded);
  }

  async saveSettings() {
    await this.saveData(this.settings);
    this.folderService.setDebugLogging(this.settings.debugLogging);
    this.folderService.setAutoLockSettings({
      idleMinutes: this.settings.autoLockIdleMinutes,
      lockOnBackground: this.settings.autoLockOnBackground,
    });
  }
}
