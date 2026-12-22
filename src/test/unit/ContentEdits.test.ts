import type EncryptedFoldersPlugin from '../../../main';
import { registerEventSubscriptions } from '../../events/EventSubscriptions';
import { BatchProcessor } from '../../services/BatchProcessor';
import { createTestServices } from '../fixtures/VaultFixture';

const noop = () => {};

test('ordinary edits record activity without discovery, reconciliation or a recursive plaintext walk', () => {
  const batchProcessor = new BatchProcessor();
  const { app, folderService, addFolder, addFile, emit } = createTestServices({ batchProcessor });
  const folder = addFolder('work');
  const note = addFile(folder, 'draft.md', 'draft');
  const activity = vi.spyOn(folderService, 'recordActivityForItem');
  const sync = vi.spyOn(folderService, 'requestSyncFolders');
  const reconcile = vi.spyOn(folderService, 'reconcileFolderState');
  const collect = vi.spyOn(batchProcessor, 'collectProcessableFiles');
  registerEventSubscriptions({
    plugin: { app, folderService, registerEvent: noop, registerDomEvent: noop } as unknown as EncryptedFoldersPlugin,
    recordActiveFolderActivity: noop,
    handleVisibilityChange: noop,
    handleIdleAutoLock: noop,
  });
  for (let i = 0; i < 100; i++) emit('modify', note);
  expect(activity).toHaveBeenCalledTimes(100);
  expect(sync).not.toHaveBeenCalled();
  expect(reconcile).not.toHaveBeenCalled();
  expect(collect).not.toHaveBeenCalled();
});
