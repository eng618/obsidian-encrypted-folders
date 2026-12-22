import { createTestServices } from '../fixtures/VaultFixture';

test('distinguishes unavailable metadata, cancellation, conflicts and bad credentials', async () => {
  const { folderService, addFolder } = createTestServices();
  const folder = addFolder('results');
  const run = (signal?: AbortSignal) => folderService.runFolderOperation(folder, 'wrong', 'auto', { signal });
  expect((await run()).kind).toBe('metadata-unavailable');
  await folderService.createEncryptedFolder(folder, 'fixture-pass', true);
  expect((await run(AbortSignal.abort())).kind).toBe('cancelled');
  const pending = run();
  expect((await run()).kind).toBe('conflict');
  expect((await pending).kind).toBe('incorrect-credentials');
  expect(folderService.isTransitioning(folder)).toBe(false);
});
