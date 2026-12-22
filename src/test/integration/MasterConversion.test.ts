import { createTestServices } from '../fixtures/VaultFixture';
test('convert master to custom and back', async () => {
  const { addFile, addFolder, folderService } = createTestServices();
  await folderService.setupMasterPassword('master-pass-123');
  const masterRecoveryKey = await folderService.unwrapMasterRecoveryKey('master-pass-123');
  const folder = addFolder('convert-me');
  addFile(folder, 'a.md', 'aaa');
  await folderService.createEncryptedFolder(folder, 'master-pass-123', true, undefined, {
    kind: 'master',
    masterRecoveryKey,
  });

  const customRecovery = await folderService.convertToCustom(folder, 'master-pass-123', 'custom-new-123', 'Work');
  let metadata = await folderService.readFolderMetadata(folder);
  expect(metadata?.passwordKind).toBe('custom');
  expect(metadata?.passwordLabel).toBe('Work');
  expect(metadata?.wrappedMasterKeyMasterRecovery).toBeUndefined();
  expect(await folderService.unlockFolder(folder, 'custom-new-123')).toBe(true);
  await folderService.lockFolder(folder);
  expect(await folderService.unlockFolder(folder, customRecovery, true)).toBe(true);
  await folderService.lockFolder(folder);

  await folderService.convertToMaster(folder, 'custom-new-123', 'master-pass-123');
  metadata = await folderService.readFolderMetadata(folder);
  expect(metadata?.passwordKind).toBe('master');
  expect(metadata?.passwordLabel).toBeUndefined();
  expect(metadata?.wrappedMasterKeyMasterRecovery).toBeTruthy();
  // Old custom secret no longer works.
  expect(await folderService.unlockFolderWithAutoDetect(folder, 'custom-new-123')).toBe(false);
  expect(await folderService.unlockFolderWithAutoDetect(folder, 'master-pass-123')).toBe(true);
  await folderService.lockFolder(folder);
});

test('changeCustomPassword rotates secret and recovery', async () => {
  const { addFile, addFolder, folderService } = createTestServices();
  const folder = addFolder('rotate-me');
  addFile(folder, 'a.md', 'aaa');
  const oldRecovery = await folderService.createEncryptedFolder(folder, 'custom-old-123', true, undefined, {
    kind: 'custom',
    label: 'Diary',
  });
  const newRecovery = await folderService.changeCustomPassword(folder, 'custom-old-123', 'custom-new-456');
  expect(newRecovery).not.toBe(oldRecovery);
  expect(await folderService.unlockFolder(folder, 'custom-new-456')).toBe(true);
  await folderService.lockFolder(folder);
  expect(await folderService.unlockFolder(folder, 'custom-old-123')).toBe(false);
  expect(await folderService.unlockFolder(folder, newRecovery, true)).toBe(true);
  const metadata = await folderService.readFolderMetadata(folder);
  expect(metadata?.passwordLabel).toBe('Diary');
  await expect(folderService.changeCustomPassword(folder, 'wrong', 'another-new-1')).rejects.toThrow(
    /Authentication failed/,
  );
});

test('relabelFolder requires secret while locked', async () => {
  const { addFile, addFolder, folderService } = createTestServices();
  const folder = addFolder('relabel-me');
  addFile(folder, 'a.md', 'aaa');
  await folderService.createEncryptedFolder(folder, 'custom-pass-123', true, undefined, {
    kind: 'custom',
    label: 'Old',
  });
  await expect(folderService.relabelFolder(folder, 'New')).rejects.toThrow(/required/);
  await expect(folderService.relabelFolder(folder, 'New', 'wrong')).rejects.toThrow(/Authentication failed/);
  await folderService.relabelFolder(folder, '  New Title ', 'custom-pass-123');
  expect((await folderService.readFolderMetadata(folder))?.passwordLabel).toBe('New Title');
  await expect(folderService.relabelFolder(folder, '   ')).rejects.toThrow(/title is required/);
});

test('listFolderPasswordKinds summarizes folders', async () => {
  const { addFile, addFolder, folderService } = createTestServices();
  await folderService.setupMasterPassword('master-pass-123');
  const masterRecoveryKey = await folderService.unwrapMasterRecoveryKey('master-pass-123');
  const m = addFolder('m');
  addFile(m, 'a.md', 'a');
  await folderService.createEncryptedFolder(m, 'master-pass-123', true, undefined, {
    kind: 'master',
    masterRecoveryKey,
  });
  const c = addFolder('c');
  addFile(c, 'a.md', 'a');
  await folderService.createEncryptedFolder(c, 'custom-pass-123', true, undefined, {
    kind: 'custom',
    label: 'Stuff',
  });
  const summaries = await folderService.listFolderPasswordKinds();
  expect(summaries).toHaveLength(2);
  expect(summaries.find((s) => s.path === 'm')?.kind).toBe('master');
  expect(summaries.find((s) => s.path === 'c')?.label).toBe('Stuff');
});
