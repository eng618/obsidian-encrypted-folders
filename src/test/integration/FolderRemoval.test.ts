import type { TFile } from 'obsidian';
import { TFolder } from 'obsidian';

import { createTestServices } from '../fixtures/VaultFixture';
it('should permanently remove encryption', async () => {
  const { files, folderService } = createTestServices();
  const folder = new TFolder();
  folder.path = 'to-be-decrypted';
  folder.children = [];
  files.set(folder.path, folder);

  const password = 'password123';
  await folderService.createEncryptedFolder(folder, password, true);

  // Verify it is encrypted and locked
  expect(folderService.isEncryptedFolder(folder)).toBe(true);
  expect(folderService.isUnlocked(folder)).toBe(false);
  expect(files.has(`${folder.path}/obsidian-folder-meta.json`)).toBe(true);

  // Remove encryption
  const success = await folderService.removeEncryption(folder, password);

  expect(success).toBe(true);
  expect(folderService.isEncryptedFolder(folder)).toBe(false);
  expect(folderService.isUnlocked(folder)).toBe(false);

  // Metadata should be gone
  expect(files.has(`${folder.path}/obsidian-folder-meta.json`)).toBe(false);
  expect(files.has(`${folder.path}/README_ENCRYPTED.md`)).toBe(false);
});

it('should keep metadata when removal is attempted with locked remaining', async () => {
  const { app, addFile, addFolder, folderService } = createTestServices();
  const folder = addFolder('partial-remove');
  addFile(folder, 'good.md', 'good content');
  addFile(folder, 'bad.md', 'bad content');
  await folderService.createEncryptedFolder(folder, 'password123', true);

  const corruptLocked = app.vault.getAbstractFileByPath('partial-remove/bad.md.locked') as TFile;
  await app.vault.modifyBinary(corruptLocked, new TextEncoder().encode('ENC!invalid_ciphertext_bytes').buffer);

  await expect(folderService.removeEncryption(folder, 'password123')).rejects.toThrow(/encrypted file/);
  expect(folderService.isEncryptedFolder(folder)).toBe(true);
  expect(app.vault.getAbstractFileByPath('partial-remove/obsidian-folder-meta.json')).not.toBeNull();
  expect(app.vault.getAbstractFileByPath('partial-remove/bad.md.locked')).not.toBeNull();
  expect(app.vault.getAbstractFileByPath('partial-remove/good.md')).not.toBeNull();

  await expect(folderService.removeEncryption(folder)).rejects.toThrow(/encrypted file/);
  expect(app.vault.getAbstractFileByPath('partial-remove/obsidian-folder-meta.json')).not.toBeNull();
});
