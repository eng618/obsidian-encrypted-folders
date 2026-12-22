import { TFile, TFolder } from 'obsidian';

import { createTestServices } from '../fixtures/VaultFixture';
it('should rollback to plaintext if encryption is interrupted', async () => {
  const { app, files, getOptionalTFile, fileService, folderService } = createTestServices();
  const folder = new TFolder();
  folder.path = 'rollback-test';
  folder.children = [];
  files.set(folder.path, folder);

  const file1 = new TFile();
  file1.name = 'note1.md';
  file1.path = 'rollback-test/note1.md';
  file1.stat = { size: 10, mtime: 0, ctime: 0 };
  Object.assign(file1, { data: new TextEncoder().encode('content 1').buffer });
  file1.parent = folder;
  folder.children.push(file1);
  files.set(file1.path, file1);

  const file2 = new TFile();
  file2.name = 'note2.md';
  file2.path = 'rollback-test/note2.md';
  file2.stat = { size: 10, mtime: 0, ctime: 0 };
  Object.assign(file2, { data: new TextEncoder().encode('content 2').buffer });
  file2.parent = folder;
  folder.children.push(file2);
  files.set(file2.path, file2);

  const password = 'password123';

  // Mock a failure during the second file's promotion to its final path
  const originalRenameFile = fileService.renameFile.bind(fileService);
  fileService.renameFile = async (file: TFile, newPath: string) => {
    if (newPath === 'rollback-test/note2.md.locked') {
      throw new Error('Disk full or crash');
    }
    return originalRenameFile(file, newPath);
  };

  await expect(folderService.createEncryptedFolder(folder, password, true)).rejects.toThrow(/Disk full or crash/);

  // Restore original renameFile for verification
  fileService.renameFile = originalRenameFile;

  // File 1 should have been rolled back to plaintext
  const restoredFile1 = getOptionalTFile('rollback-test/note1.md');
  expect(restoredFile1).not.toBeNull();
  if (!restoredFile1) {
    throw new Error('Expected restored file at rollback-test/note1.md');
  }
  expect(new TextDecoder().decode(await app.vault.readBinary(restoredFile1))).toBe('content 1');

  // File 2 should still be plaintext (never encrypted)
  const restoredFile2 = getOptionalTFile('rollback-test/note2.md');
  expect(restoredFile2).not.toBeNull();
  if (!restoredFile2) {
    throw new Error('Expected restored file at rollback-test/note2.md');
  }
  expect(new TextDecoder().decode(await app.vault.readBinary(restoredFile2))).toBe('content 2');

  // No .locked files should remain
  expect(app.vault.getAbstractFileByPath('rollback-test/note1.md.locked')).toBeNull();
  expect(app.vault.getAbstractFileByPath('rollback-test/note2.md.locked')).toBeNull();
});

it('should cancel folder processing and rollback encrypted files', async () => {
  const { app, addFile, addFolder, encryptionService, folderService } = createTestServices();
  const folder = addFolder('cancel-encrypt');
  addFile(folder, 'a.md', 'a');
  addFile(folder, 'b.md', 'b');
  const key = await encryptionService.generateMasterKey();
  const abortController = new AbortController();
  const abortError = new Error('Operation cancelled.');
  abortError.name = 'AbortError';

  await expect(
    folderService.encryptFolderContents(folder, key, {
      maxConcurrentFiles: 1,
      signal: abortController.signal,
      onProgress: (event) => {
        if (event.status === 'processing' && event.processedFiles === 0) {
          abortController.abort(abortError);
        }
      },
    }),
  ).rejects.toMatchObject({ name: 'AbortError' });

  expect(app.vault.getAbstractFileByPath('cancel-encrypt/a.md.locked')).toBeNull();
  expect(app.vault.getAbstractFileByPath('cancel-encrypt/b.md.locked')).toBeNull();
  expect(app.vault.getAbstractFileByPath('cancel-encrypt/a.md')).toBeDefined();
  expect(app.vault.getAbstractFileByPath('cancel-encrypt/b.md')).toBeDefined();
});

it('should use atomic staging writes and leave original intact if staging fails', async () => {
  const { app, addFile, addFolder, encryptionService, fileService, folderService } = createTestServices();
  const folder = addFolder('atomic-test');
  const file = addFile(folder, 'note.md', 'important plaintext note');
  const key = await encryptionService.generateMasterKey();

  // Mock writeBinary to corrupt .locked.tmp writes
  const originalWriteBinary = fileService.writeBinary.bind(fileService);
  fileService.writeBinary = async (path: string, data: ArrayBuffer) => {
    if (path.endsWith('.locked.tmp')) {
      // Write corrupted bytes without MAGIC header
      return originalWriteBinary(path, new TextEncoder().encode('BAD_HEADER').buffer);
    }
    return originalWriteBinary(path, data);
  };

  await expect(folderService.encryptFile(file, key)).rejects.toThrow('Staging write integrity check failed');
  fileService.writeBinary = originalWriteBinary;

  // Original file must remain intact!
  expect(app.vault.getAbstractFileByPath('atomic-test/note.md')).not.toBeNull();
  expect(app.vault.getAbstractFileByPath('atomic-test/note.md.locked')).toBeNull();
});

it('should clean up staging files when the final promotion fails', async () => {
  const { app, addFile, addFolder, encryptionService, fileService, folderService } = createTestServices();
  const folder = addFolder('final-write-fail');
  const file = addFile(folder, 'note.md', 'important plaintext note');
  const key = await encryptionService.generateMasterKey();

  const originalRenameFile = fileService.renameFile.bind(fileService);
  fileService.renameFile = async () => {
    throw new Error('disk full');
  };

  await expect(folderService.encryptFile(file, key)).rejects.toThrow('disk full');
  fileService.renameFile = originalRenameFile;

  expect(app.vault.getAbstractFileByPath('final-write-fail/note.md.locked.tmp')).toBeNull();
  expect(app.vault.getAbstractFileByPath('final-write-fail/note.md.locked')).toBeNull();
  expect(app.vault.getAbstractFileByPath('final-write-fail/note.md')).not.toBeNull();
});
