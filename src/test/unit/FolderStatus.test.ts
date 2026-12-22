import { BatchProcessor } from '../../services/BatchProcessor';
import { createTestServices } from '../fixtures/VaultFixture';

test('reuses a locked count until a structural event affects that folder', () => {
  const batchProcessor = new BatchProcessor(['obsidian-folder-meta.json']);
  const scan = vi.spyOn(batchProcessor, 'collectPlaintextFiles');
  const { folderService, addFolder, addFile } = createTestServices({ batchProcessor });
  const folder = addFolder('private');
  addFile(folder, 'obsidian-folder-meta.json', '{}');
  expect(folderService.getFolderStatus(folder).kind).toBe('locked');
  folderService.invalidateStatus('other/note.md');
  folderService.getFolderStatus(folder);
  expect(scan).toHaveBeenCalledTimes(1);
  const file = addFile(folder, 'new.md', 'hello');
  folderService.invalidateStatus(file.path);
  expect(folderService.getFolderStatus(folder)).toEqual({ kind: 'partially-encrypted', count: 1 });
  expect(scan).toHaveBeenCalledTimes(2);
});

test('an operation invalidates only its own folder and unreadable metadata reports an error', async () => {
  const batchProcessor = new BatchProcessor(['obsidian-folder-meta.json']);
  const { folderService, addFolder, addFile } = createTestServices({ batchProcessor });
  const a = addFolder('a');
  const b = addFolder('b');
  for (const folder of [a, b]) addFile(folder, 'obsidian-folder-meta.json', 'invalid');
  const scan = vi.spyOn(batchProcessor, 'collectPlaintextFiles');
  folderService.getFolderStatus(a);
  expect((await folderService.runFolderOperation(b, 'test', 'auto')).kind).toBe('metadata-unavailable');
  expect(folderService.getFolderStatus(b).kind).toBe('error');
  folderService.getFolderStatus(a);
  expect(scan).toHaveBeenCalledOnce();
});
