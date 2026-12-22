import { App, TFolder, type TFile } from 'obsidian';

import type EncryptedFoldersPlugin from '../../main';
import { registerEventSubscriptions } from '../events/EventSubscriptions';
import { EncryptionService } from '../services/EncryptionService';
import { FileService } from '../services/FileService';
import { FolderService } from '../services/FolderService';
import { LockedFolderReprocessCoordinator } from '../ui/flows/LockedFolderReprocessCoordinator';
import { PasswordModal } from '../ui/PasswordModal';

vi.mock('../ui/ExplorerIndicators', () => ({ scheduleExplorerIndicators: vi.fn<() => void>() }));
vi.mock('../ui/ProcessingRunner', () => ({
  runWithProcessingModal: (_app: App, _title: string, run: () => Promise<boolean>) => run(),
}));

describe('locked folder prompts', () => {
  let app: App;
  let folder: TFolder;
  let service: FolderService;
  let coordinator: LockedFolderReprocessCoordinator;
  let dialogs: PasswordModal[];
  const add = (name: string) => app.vault.createBinary(`secret/${name}`, new TextEncoder().encode('note').buffer);
  const emit = (event: string, item: TFile | TFolder, oldPath?: string) => {
    const handler = vi.mocked(app.vault.on).mock.calls.find(([name]) => String(name) === event)?.[1];
    if (!handler) throw new Error(`Missing handler for ${event}`);
    (handler as (file: TFile | TFolder, path?: string) => void)(item, oldPath);
  };

  beforeEach(async () => {
    vi.useFakeTimers();
    app = new App();
    folder = Object.assign(new TFolder(), { path: 'secret', children: [] });
    (app.vault as any).files.set(folder.path, folder);
    service = new FolderService(
      new EncryptionService(),
      new FileService(app.vault, async (file) => {
        await app.fileManager.trashFile(file);
      }),
      app,
    );
    coordinator = new LockedFolderReprocessCoordinator(app, service, () => 3);
    vi.spyOn(service, 'requestSyncFolders').mockImplementation(() => {});
    dialogs = [];
    vi.spyOn(PasswordModal.prototype, 'onOpen').mockImplementation(function (this: PasswordModal) {
      dialogs.push(this);
    });
    registerEventSubscriptions({
      plugin: {
        app,
        folderService: service,
        reprocessCoordinator: coordinator,
        registerEvent: vi.fn<() => void>(),
        registerDomEvent: vi.fn<() => void>(),
      } as unknown as EncryptedFoldersPlugin,
      recordActiveFolderActivity: vi.fn<() => void>(),
      handleVisibilityChange: vi.fn<() => void>(),
      handleIdleAutoLock: vi.fn<() => void>(),
    });
    await add('existing.md');
    await service.createEncryptedFolder(folder, 'password123', true);
  });

  afterEach(() => {
    coordinator.dispose();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('ignores restored files during slow unlock and template edits after unlock', async () => {
    const decrypt = service.decryptFolderContents.bind(service);
    const duringRestore = vi.fn<(active: boolean, count: number, state: string) => void>();
    vi.spyOn(service, 'decryptFolderContents').mockImplementationOnce(async (...args) => {
      const result = await decrypt(...args);
      emit('create', app.vault.getAbstractFileByPath('secret/existing.md') as TFile);
      await service.reconcileFolderState(folder);
      await vi.advanceTimersByTimeAsync(1000);
      const metadata = app.vault.getAbstractFileByPath('secret/obsidian-folder-meta.json') as TFile;
      const state = JSON.parse(new TextDecoder().decode(await app.vault.readBinary(metadata))).state;
      duringRestore(service.isTransitioning(folder), dialogs.length, state);
      return result;
    });
    expect(await service.unlockFolder(folder, 'password123')).toBe(true);
    expect(duringRestore).toHaveBeenCalledWith(true, 0, 'unlocking');
    expect(service.isTransitioning(folder)).toBe(false);
    const note = await add('Untitled.md');
    emit('create', note);
    await app.vault.rename(note, 'secret/Journal.md');
    emit('rename', note, 'secret/Untitled.md');
    for (let i = 0; i < 3; i++) {
      emit('modify', note);
      await vi.advanceTimersByTimeAsync(600);
    }
    expect(dialogs).toHaveLength(0);
    await service.lockFolder(folder);
    emit('create', await add('another.md'));
    await vi.advanceTimersByTimeAsync(500);
    expect(dialogs).toHaveLength(1);
  });

  it('debounces a burst, remembers dismissal across edits and renames, and prompts for a new file', async () => {
    const note = await add('one.md');
    emit('create', note);
    await vi.advanceTimersByTimeAsync(300);
    emit('rename', note, 'old.md');
    await vi.advanceTimersByTimeAsync(499);
    expect(dialogs).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    dialogs[0].close();
    const queue = vi.spyOn(coordinator, 'queueForItem');
    const activity = vi.spyOn(service, 'recordActivityForItem');
    emit('modify', note);
    emit('modify', folder);
    expect(activity).toHaveBeenCalledWith(note);
    expect(queue).not.toHaveBeenCalled();
    await app.vault.rename(note, 'secret/renamed.md');
    emit('rename', note, 'secret/one.md');
    await vi.advanceTimersByTimeAsync(600);
    expect(dialogs).toHaveLength(1);
    emit('create', await add('two.md'));
    await vi.advanceTimersByTimeAsync(500);
    expect(dialogs).toHaveLength(2);
  });

  it.each([0, 500])('cancels pending or open prompts on unlock after %i ms', async (delay) => {
    emit('create', await add('new.md'));
    await vi.advanceTimersByTimeAsync(delay);
    const close = vi.spyOn(PasswordModal.prototype, 'close');
    expect(await service.unlockFolder(folder, 'password123')).toBe(true);
    await vi.advanceTimersByTimeAsync(600);
    expect(dialogs).toHaveLength(delay ? 1 : 0);
    expect(close).toHaveBeenCalledTimes(delay ? 1 : 0);
  });

  it('does not dismiss files that arrived after the dialog opened', async () => {
    emit('create', await add('one.md'));
    await vi.advanceTimersByTimeAsync(500);
    emit('create', await add('two.md'));
    await vi.advanceTimersByTimeAsync(500);
    expect(dialogs).toHaveLength(1);
    dialogs[0].close();
    await vi.advanceTimersByTimeAsync(500);
    expect(dialogs).toHaveLength(2);
    dialogs[1].close();
    await vi.advanceTimersByTimeAsync(500);
    expect(dialogs).toHaveLength(2);
  });

  it('cancels timers on folder deletion and closes dialogs on disposal', async () => {
    const note = await add('new.md');
    emit('create', note);
    emit('delete', folder);
    await vi.advanceTimersByTimeAsync(500);
    expect(dialogs).toHaveLength(0);
    emit('create', note);
    await vi.advanceTimersByTimeAsync(500);
    const close = vi.spyOn(dialogs[0], 'close');
    coordinator.dispose();
    expect(close).toHaveBeenCalledOnce();
    coordinator.queueForItem(note);
    await vi.advanceTimersByTimeAsync(500);
    expect(dialogs).toHaveLength(1);
  });

  it('closes a stale submission without counting a password failure', async () => {
    const note = await add('new.md');
    emit('create', note);
    await vi.advanceTimersByTimeAsync(500);
    await app.vault.delete(note);
    const reprocess = vi.spyOn(service, 'reprocessLockedFolder');
    const error = document.createElement('div');
    await (dialogs[0] as any).submit(error);
    expect(reprocess).not.toHaveBeenCalled();
    expect(error.textContent).toBe('');
  });

  it('keeps genuine password failures retryable and releases the guard on both outcomes', async () => {
    emit('create', await add('new.md'));
    await vi.advanceTimersByTimeAsync(500);
    const error = document.createElement('div');
    const modal = dialogs[0] as any;
    modal.password = 'wrong';
    await modal.submit(error);
    expect(error.textContent).toContain('Incorrect password');
    expect(service.isTransitioning(folder)).toBe(false);
    modal.password = 'password123';
    await modal.submit(error);
    expect(service.isTransitioning(folder)).toBe(false);
    expect(service.isUnlocked(folder)).toBe(false);
    expect(app.vault.getAbstractFileByPath('secret/new.md.locked')).toBeTruthy();
  });
});
