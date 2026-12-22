import { TFile, TFolder } from 'obsidian';

import { createTestServices } from '../fixtures/VaultFixture';
test('should reuse derived keys across password retries within a cache session', async () => {
  const { addFile, addFolder, encryptionService, folderService } = createTestServices();
  const folder = addFolder('kdf-cache');
  addFile(folder, 'note.md', 'cache content');
  await folderService.createEncryptedFolder(folder, 'password123', true);

  const splitSpy = vi.spyOn(encryptionService, 'deriveSecretKeys');
  const cache = folderService.createDerivationCache();

  // Wrong password twice, then correct: two distinct secrets → two KDFs.
  expect(await folderService.unlockFolder(folder, 'wrong', false, undefined, cache)).toBe(false);
  expect(await folderService.unlockFolder(folder, 'wrong', false, undefined, cache)).toBe(false);
  expect(splitSpy).toHaveBeenCalledTimes(1);

  // Re-lock via a fresh folder state is unnecessary here; correct password
  // derives once more then succeeds.
  expect(await folderService.unlockFolder(folder, 'password123', false, undefined, cache)).toBe(true);
  expect(splitSpy).toHaveBeenCalledTimes(2);

  cache.clear();
  splitSpy.mockRestore();
});

it('should fail to unlock with incorrect password', async () => {
  const { files, folderService } = createTestServices();
  const folder = new TFolder();
  folder.path = 'wrongpass';
  folder.children = [];
  files.set(folder.path, folder);

  await folderService.createEncryptedFolder(folder, 'correctpass');
  await folderService.lockFolder(folder);

  const success = await folderService.unlockFolder(folder, 'wrongpass');
  expect(success).toBe(false);
  expect(folderService.isUnlocked(folder)).toBe(false);
});

it('should handle unlockFolder when folder is not encrypted', async () => {
  const { files, folderService } = createTestServices();
  const folder = new TFolder();
  folder.path = 'notencrypted';
  folder.children = [];
  files.set(folder.path, folder);

  // Try to unlock a non-encrypted folder
  const success = await folderService.unlockFolder(folder, 'anypass');
  expect(success).toBe(false);
});

it('should fail unlock when locked payload files are still syncing', async () => {
  const { app, files, requireTFile, folderService } = createTestServices();
  const folder = new TFolder();
  folder.path = 'sync-gap';
  folder.children = [];
  files.set(folder.path, folder);

  const file = new TFile();
  file.name = 'note.md';
  file.path = 'sync-gap/note.md';
  file.stat = { size: 10, mtime: 0, ctime: 0 };
  Object.assign(file, { data: new TextEncoder().encode('my secret').buffer });
  file.parent = folder;
  folder.children.push(file);
  files.set(file.path, file);

  await folderService.createEncryptedFolder(folder, 'password123', true);

  const lockedFile = requireTFile('sync-gap/note.md.locked');
  expect(lockedFile).toBeDefined();

  await app.fileManager.trashFile(lockedFile);

  const success = await folderService.unlockFolder(folder, 'password123');
  expect(success).toBe(false);
  expect(folderService.isUnlocked(folder)).toBe(false);

  const metaFile = requireTFile('sync-gap/obsidian-folder-meta.json');
  const metaData = await app.vault.readBinary(metaFile);
  const metadata = JSON.parse(new TextDecoder().decode(metaData));
  expect(metadata.state).toBe('error');
  expect(metadata.lastError).toContain('Encrypted files are still syncing');
});

it('should detect metadata tampering via MAC verification failure', async () => {
  const { app, addFile, addFolder, folderService } = createTestServices();
  const folder = addFolder('tamper-test');
  addFile(folder, 'secret.md', 'secret content');
  await folderService.createEncryptedFolder(folder, 'mypassword', true);

  const metaFile = app.vault.getAbstractFileByPath('tamper-test/obsidian-folder-meta.json') as TFile;
  expect(metaFile).not.toBeNull();

  const metaBuf = await app.vault.readBinary(metaFile);
  const metaStr = new TextDecoder().decode(metaBuf);
  const metadata = JSON.parse(metaStr);

  // Tamper with iterations parameter
  metadata.iterations = 1000;
  await app.vault.modifyBinary(metaFile, new TextEncoder().encode(JSON.stringify(metadata, null, 2)).buffer);

  const unlockResult = await folderService.unlockFolder(folder, 'mypassword');
  expect(unlockResult).toBe(false);
});

it('should continue decrypting valid files when an individual file is corrupted', async () => {
  const { app, addFile, addFolder, encryptionService, folderService } = createTestServices();
  const folder = addFolder('partial-corrupt');
  addFile(folder, 'good.md', 'good content');
  addFile(folder, 'corrupt.md', 'corrupt content');

  const key = await encryptionService.generateMasterKey();
  await folderService.encryptFolderContents(folder, key);

  // Corrupt one .locked file on disk
  const corruptLocked = app.vault.getAbstractFileByPath('partial-corrupt/corrupt.md.locked') as TFile;
  await app.vault.modifyBinary(corruptLocked, new TextEncoder().encode('ENC!invalid_ciphertext_bytes').buffer);

  // Decrypt folder - should decrypt good.md successfully and report the failure
  const errors = await folderService.decryptFolderContents(folder, key);
  expect(errors).toHaveLength(1);
  expect(errors[0].path).toBe('partial-corrupt/corrupt.md.locked');

  expect(app.vault.getAbstractFileByPath('partial-corrupt/good.md')).not.toBeNull();
  expect(app.vault.getAbstractFileByPath('partial-corrupt/good.md.locked')).toBeNull();
  expect(app.vault.getAbstractFileByPath('partial-corrupt/corrupt.md.locked')).not.toBeNull();
});

it('should reject truncated encrypted files with a clear error', async () => {
  const { app, addFile, addFolder, encryptionService, folderService } = createTestServices();
  const folder = addFolder('truncated');
  addFile(folder, 'note.md', 'content');
  const key = await encryptionService.generateMasterKey();
  await folderService.encryptFolderContents(folder, key);

  const locked = app.vault.getAbstractFileByPath('truncated/note.md.locked') as TFile;
  // MAGIC header only: passes hasMagic but is shorter than header + IV.
  await app.vault.modifyBinary(locked, new TextEncoder().encode('ENC!').buffer);

  await expect(folderService.decryptFile(locked, key)).rejects.toThrow(/truncated or corrupt/);
});

it('should record partial decrypt failures on the unlocked state', async () => {
  const { app, addFile, addFolder, folderService } = createTestServices();
  const folder = addFolder('partial-unlock');
  addFile(folder, 'good.md', 'good content');
  addFile(folder, 'bad.md', 'bad content');
  await folderService.createEncryptedFolder(folder, 'password123', true);

  const corruptLocked = app.vault.getAbstractFileByPath('partial-unlock/bad.md.locked') as TFile;
  await app.vault.modifyBinary(corruptLocked, new TextEncoder().encode('ENC!invalid_ciphertext_bytes').buffer);

  const unlocked = await folderService.unlockFolder(folder, 'password123');
  expect(unlocked).toBe(true);
  expect(app.vault.getAbstractFileByPath('partial-unlock/good.md')).not.toBeNull();

  const metaFile = app.vault.getAbstractFileByPath('partial-unlock/obsidian-folder-meta.json') as TFile;
  const metaStr = new TextDecoder().decode(await app.vault.readBinary(metaFile));
  const metadata = JSON.parse(metaStr);
  expect(metadata.state).toBe('unlocked');
  expect(metadata.lastError).toMatch(/Partial decrypt/);
});
