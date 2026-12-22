import { TFile, TFolder } from 'obsidian';

import { createTestServices } from '../fixtures/VaultFixture';
test('should encrypt and unlock a folder with contents', async () => {
  const { app, files, requireTFile, getOptionalTFile, folderService } = createTestServices();
  // Setup mock folder and file
  const folder = new TFolder();
  folder.path = 'secret';
  folder.children = [];
  files.set(folder.path, folder);

  const file = new TFile();
  file.name = 'note.md';
  file.path = 'secret/note.md';
  file.stat = { size: 10, mtime: 0, ctime: 0 };
  Object.assign(file, { data: new TextEncoder().encode('my secret').buffer });
  file.parent = folder;
  folder.children.push(file);
  files.set(file.path, file);

  // Encrypt and lock immediately for testing
  const password = 'password123';
  const recoveryKey = await folderService.createEncryptedFolder(folder, password, true);
  expect(recoveryKey).toBeDefined();

  // Check file is encrypted and renamed (has MAGIC)
  const lockedFile = requireTFile('secret/note.md.locked');
  expect(lockedFile).toBeDefined();
  const encryptedData = await app.vault.readBinary(lockedFile);
  const view = new Uint8Array(encryptedData);
  expect(new TextDecoder().decode(view.slice(0, 4))).toBe('ENC!');

  // Plaintext file should be gone
  expect(app.vault.getAbstractFileByPath('secret/note.md')).toBeNull();

  // Check README exists immediately after lock
  const readmeFile = requireTFile('secret/README_ENCRYPTED.md');
  expect(readmeFile).toBeDefined();
  const readmeContent = new TextDecoder().decode(await app.vault.readBinary(readmeFile));
  expect(readmeContent).toContain('# Encrypted files in secret');
  expect(readmeContent).toContain('readable without a password');
  expect(readmeContent).toContain('Mobile: Long-press this folder in the file explorer');

  // Folder should not be unlocked since we locked immediately
  expect(folderService.isUnlocked(folder)).toBe(false);

  // Unlock
  const success = await folderService.unlockFolder(folder, password);
  expect(success).toBe(true);
  expect(folderService.isUnlocked(folder)).toBe(true);

  // Check README is gone
  const readmeFileGone = app.vault.getAbstractFileByPath('secret/README_ENCRYPTED.md');
  expect(readmeFileGone).toBeNull();

  // Check file is decrypted and renamed back
  const decryptedFile = getOptionalTFile('secret/note.md');
  expect(decryptedFile).not.toBeNull();
  if (!decryptedFile) {
    throw new Error('Expected decrypted file at secret/note.md');
  }
  const decryptedData = await app.vault.readBinary(decryptedFile);
  expect(new TextDecoder().decode(decryptedData)).toBe('my secret');
});

test('should pay one PBKDF2 per secret on create and unlock (split KDF)', async () => {
  const { addFile, addFolder, encryptionService, folderService } = createTestServices();
  const folder = addFolder('kdf-count');
  addFile(folder, 'note.md', 'kdf content');

  const splitSpy = vi.spyOn(encryptionService, 'deriveSecretKeys');
  const legacyKeySpy = vi.spyOn(encryptionService, 'deriveKey');
  const legacyHmacSpy = vi.spyOn(encryptionService, 'deriveHmacKey');

  await folderService.createEncryptedFolder(folder, 'password123', true);
  // One split derivation for the password, one for the recovery key —
  // no legacy double-KDF derivations.
  expect(splitSpy).toHaveBeenCalledTimes(2);
  expect(legacyKeySpy).not.toHaveBeenCalled();
  expect(legacyHmacSpy).not.toHaveBeenCalled();

  splitSpy.mockClear();
  const unlocked = await folderService.unlockFolder(folder, 'password123');
  expect(unlocked).toBe(true);
  // Single derivation covers both MAC verification and unwrapping.
  expect(splitSpy).toHaveBeenCalledTimes(1);

  splitSpy.mockRestore();
  legacyKeySpy.mockRestore();
  legacyHmacSpy.mockRestore();
});

it('should prevent nested encryption', async () => {
  const { files, folderService } = createTestServices();
  const parent = new TFolder();
  parent.path = 'parent';
  parent.children = [];
  files.set(parent.path, parent);

  const sub = new TFolder();
  sub.path = 'parent/sub';
  sub.name = 'sub';
  sub.parent = parent;
  sub.children = [];
  parent.children.push(sub);
  files.set(sub.path, sub);

  // Encrypt parent
  await folderService.createEncryptedFolder(parent, 'password');

  // Attempt to encrypt subfolder
  await expect(folderService.createEncryptedFolder(sub, 'password')).rejects.toThrow(
    'Nested encryption is not allowed',
  );
});

it('should handle encrypt and decrypt of subfolders', async () => {
  const { app, files, requireTFile, folderService } = createTestServices();
  const parent = new TFolder();
  parent.path = 'parentfolder';
  parent.children = [];
  files.set(parent.path, parent);

  const subfolder = new TFolder();
  subfolder.path = 'parentfolder/subfolder';
  subfolder.name = 'subfolder';
  subfolder.parent = parent;
  subfolder.children = [];
  parent.children.push(subfolder);
  files.set(subfolder.path, subfolder);

  const subfile = new TFile();
  subfile.name = 'subfile.md';
  subfile.path = 'parentfolder/subfolder/subfile.md';
  subfile.stat = { size: 5, mtime: 0, ctime: 0 };
  Object.assign(subfile, { data: new TextEncoder().encode('hello').buffer });
  subfile.parent = subfolder;
  subfolder.children.push(subfile);
  files.set(subfile.path, subfile);

  // Encrypt parent (should recursively encrypt subfolder contents)
  const password = 'testpass';
  await folderService.createEncryptedFolder(parent, password, true);

  // Subfolder file should be encrypted
  const lockedSubfile = app.vault.getAbstractFileByPath('parentfolder/subfolder/subfile.md.locked');
  expect(lockedSubfile).toBeDefined();

  // Unlock and verify
  await folderService.unlockFolder(parent, password);
  const decryptedSubfile = requireTFile('parentfolder/subfolder/subfile.md');
  expect(decryptedSubfile).toBeDefined();
});
