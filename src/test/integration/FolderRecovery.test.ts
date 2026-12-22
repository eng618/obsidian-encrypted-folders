import { TFolder } from 'obsidian';

import { createTestServices } from '../fixtures/VaultFixture';
test('should unlock using recovery key', async () => {
  const { files, folderService } = createTestServices();
  const folder = new TFolder();
  folder.path = 'secret2';
  folder.children = [];
  files.set(folder.path, folder);

  const password = 'password123';
  const recoveryKey = await folderService.createEncryptedFolder(folder, password);

  // Lock
  await folderService.lockFolder(folder);

  // Unlock with recovery key
  const success = await folderService.unlockFolder(folder, recoveryKey, true);
  expect(success).toBe(true);
});
