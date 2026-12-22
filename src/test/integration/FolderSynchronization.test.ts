import { TFolder } from 'obsidian';

import { createTestServices } from '../fixtures/VaultFixture';
it('should handle isEncryptedFolder for non-encrypted folder', () => {
  const { files, folderService } = createTestServices();
  const folder = new TFolder();
  folder.path = 'regular';
  folder.children = [];
  files.set(folder.path, folder);

  expect(folderService.isEncryptedFolder(folder)).toBe(false);
});

it('should handle getEncryptedParent correctly', async () => {
  const { files, folderService } = createTestServices();
  const parent = new TFolder();
  parent.path = 'encparent';
  parent.children = [];
  files.set(parent.path, parent);

  const child = new TFolder();
  child.path = 'encparent/child';
  child.name = 'child';
  child.parent = parent;
  child.children = [];
  parent.children.push(child);
  files.set(child.path, child);

  // Before encryption
  expect(folderService.getEncryptedParent(child)).toBeNull();

  // After encryption
  await folderService.createEncryptedFolder(parent, 'pass');
  expect(folderService.getEncryptedParent(child)).toBe(parent);
});

it('should correctly check isInsideEncryptedFolder', async () => {
  const { files, folderService } = createTestServices();
  const outer = new TFolder();
  outer.path = 'outer';
  outer.children = [];
  files.set(outer.path, outer);

  const inner = new TFolder();
  inner.path = 'outer/inner';
  inner.name = 'inner';
  inner.parent = outer;
  inner.children = [];
  outer.children.push(inner);
  files.set(inner.path, inner);

  expect(folderService.isInsideEncryptedFolder(inner)).toBe(false);

  await folderService.createEncryptedFolder(outer, 'securepass');

  expect(folderService.isInsideEncryptedFolder(inner)).toBe(true);
});

it('should recursively detect encrypted folders on sync', async () => {
  const { app, files, encryptionService, fileService, folderService } = createTestServices();
  const parent = new TFolder();
  parent.path = 'nested';
  parent.children = [];
  files.set(parent.path, parent);

  const folder = new TFolder();
  folder.path = 'nested/secret';
  folder.children = [];
  folder.parent = parent;
  parent.children.push(folder);
  files.set(folder.path, folder);

  await folderService.createEncryptedFolder(folder, 'password123', true);

  const freshService = new FolderService(encryptionService, fileService, app);
  await freshService.syncFolders();

  expect(freshService.isEncryptedFolder(folder)).toBe(true);
});

it('should skip the adapter tree walk when the index already found folders', async () => {
  const { addFile, addFolder, fileService, folderService } = createTestServices();
  const folder = addFolder('indexed-scan');
  addFile(folder, 'note.md', 'content');
  await folderService.createEncryptedFolder(folder, 'password123', true);

  // First sync performs the full adapter walk (stale initial state).
  const listSpy = vi.spyOn(fileService, 'list');
  await folderService.syncFolders();
  expect(listSpy).toHaveBeenCalled();
  expect(folderService.isEncryptedFolder(folder)).toBe(true);

  // Second sync finds folders via the index and skips the tree walk.
  listSpy.mockClear();
  await folderService.syncFolders();
  expect(listSpy).not.toHaveBeenCalled();
  expect(folderService.isEncryptedFolder(folder)).toBe(true);

  // Forced scans still walk the tree.
  await folderService.syncFolders(3, 300, true);
  expect(listSpy).toHaveBeenCalled();

  listSpy.mockRestore();
});

import { FolderService } from '../../services/FolderService';
