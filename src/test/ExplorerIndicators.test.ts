import { App, type Menu, type MenuItem, Setting, type SettingGroup, TFolder } from 'obsidian';

import type EncryptedFoldersPlugin from '../../main';
import { DEFAULT_SETTINGS } from '../models/Settings';
import { EncryptionService } from '../services/EncryptionService';
import { FileService } from '../services/FileService';
import { FolderService } from '../services/FolderService';
import { updateExplorerIndicators } from '../ui/ExplorerIndicators';
import { LockedFolderReprocessCoordinator } from '../ui/flows/LockedFolderReprocessCoordinator';
import { registerFolderMenu } from '../ui/menus/FolderMenuHandler';
import { PasswordModal } from '../ui/PasswordModal';
import { EncryptedFoldersSettingTab } from '../ui/settings/SettingsTab';

vi.mock('../ui/ProcessingRunner', () => ({
  runWithProcessingModal: (_app: App, _title: string, run: () => Promise<boolean>) => run(),
}));

function folderMenu(app: App, folder: TFolder, service: FolderService, coordinator: LockedFolderReprocessCoordinator) {
  const actions = new Map<string, () => void>();
  const menu = {
    addSeparator() {},
    addItem(build: (item: MenuItem) => void) {
      let title = '';
      build({
        setTitle(value: string) {
          title = value;
          return this;
        },
        setIcon() {
          return this;
        },
        onClick(callback: () => void) {
          actions.set(title, callback);
          return this;
        },
      } as unknown as MenuItem);
    },
  };
  registerFolderMenu(menu as unknown as Menu, folder, {
    app,
    folderService: service,
    getSettings: () => DEFAULT_SETTINGS,
    lockFolderWithProgress: (target) => service.lockFolder(target),
    encryptPending: (target) => coordinator.encryptPending(target),
  });
  return actions;
}

describe('folder protection indicators', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('keeps a dismissed warning visible in the explorer and settings until manual encryption', async () => {
    vi.useFakeTimers();
    const app = new App();
    const containerEl = document.createElement('div');
    vi.mocked(app.workspace.getLeavesOfType).mockReturnValue([{ view: { containerEl } }] as any);
    const addFolder = (path: string) => {
      const folder = Object.assign(new TFolder(), { path, children: [] });
      (app.vault as any).files.set(path, folder);
      const title = document.createElement('div');
      title.className = 'nav-folder-title';
      title.dataset.path = path;
      title.textContent = 'Private';
      containerEl.appendChild(title);
      return { folder, title };
    };
    const { folder, title } = addFolder('Work/Private');
    const other = addFolder('Home/Private');
    const files = new FileService(app.vault, async (file) => {
      await app.fileManager.trashFile(file);
    });
    const service = new FolderService(new EncryptionService(), files, app);
    await service.createEncryptedFolder(folder, 'password123', true);
    await service.createEncryptedFolder(other.folder, 'password123', false);
    updateExplorerIndicators(app, service);
    expect(title.classList.contains('ef-folder-locked')).toBe(true);
    expect(other.title.classList.contains('ef-folder-unlocked')).toBe(true);

    const coordinator = new LockedFolderReprocessCoordinator(app, service, () => 3);
    const open = vi.spyOn(PasswordModal.prototype, 'onOpen');
    const note = await app.vault.createBinary('Work/Private/new.md', new ArrayBuffer(10));
    coordinator.queueForItem(note);
    await vi.advanceTimersByTimeAsync(500);
    const modal = open.mock.contexts[0] as PasswordModal;
    expect(modal.contentEl.textContent).toContain('without a password');
    const buttons = modal.contentEl.querySelectorAll('button');
    expect(Array.from(buttons, (button) => button.textContent)).toEqual(['Leave unencrypted', 'Encrypt file']);
    buttons[0].click();
    updateExplorerIndicators(app, service);
    expect(title.classList.contains('ef-folder-locked')).toBe(false);
    expect(title.dataset.efWarning).toBe('1 unencrypted file');
    expect(other.title.dataset.efWarning).toBeUndefined();
    expect(service.getFoldersWithPlaintext()).toEqual([{ path: folder.path, count: 1 }]);

    const tab = new EncryptedFoldersSettingTab(app, { folderService: service } as EncryptedFoldersPlugin);
    const session = tab.getSettingDefinitions().find((item) => 'name' in item && item.name === 'Active session');
    const setting = new Setting(document.createElement('div'));
    const desc = vi.spyOn(setting, 'setDesc');
    if (session && 'render' in session) session.render?.(setting, {} as SettingGroup);
    expect(desc).toHaveBeenCalledWith(expect.stringContaining('Work/Private — 1 unencrypted file'));

    const fresh = new FolderService(new EncryptionService(), files, app);
    await fresh.syncFolders(1);
    expect(fresh.getFoldersWithPlaintext()).toEqual([{ path: folder.path, count: 1 }]);
    folderMenu(app, folder, service, coordinator).get('Encrypt 1 unencrypted file…')!();
    expect(open).toHaveBeenCalledTimes(2);
    const retry = open.mock.contexts[1] as any;
    retry.password = 'password123';
    await retry.submit(document.createElement('div'));
    updateExplorerIndicators(app, service);
    expect(service.getFoldersWithPlaintext()).toEqual([]);
    expect(app.vault.getAbstractFileByPath('Work/Private/new.md.locked')).toBeTruthy();
    expect(title.dataset.efWarning).toBeUndefined();
    expect(title.classList.contains('ef-folder-locked')).toBe(true);
    expect(folderMenu(app, folder, service, coordinator).has('Encrypt 1 unencrypted file…')).toBe(false);
    coordinator.dispose();
  });
});
