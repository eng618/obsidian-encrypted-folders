import { createTestServices } from '../fixtures/VaultFixture';
test('master folder round-trips with master password and auto-detect recovery', async () => {
  const { addFile, addFolder, folderService } = createTestServices();
  const recoveryKey = await folderService.setupMasterPassword('master-pass-123');
  const folder = addFolder('master-docs');
  addFile(folder, 'note.md', 'hello master');

  const masterRecoveryKey = await folderService.unwrapMasterRecoveryKey('master-pass-123');
  expect(masterRecoveryKey).toBe(recoveryKey);
  const returned = await folderService.createEncryptedFolder(folder, 'master-pass-123', true, undefined, {
    kind: 'master',
    masterRecoveryKey,
  });
  expect(returned).toBe(recoveryKey);

  const metadata = await folderService.readFolderMetadata(folder);
  expect(metadata?.passwordKind).toBe('master');

  // Main-box unlock with the master password.
  expect(await folderService.unlockFolderWithAutoDetect(folder, 'master-pass-123')).toBe(true);
  expect(folderService.isUnlocked(folder)).toBe(true);
  await folderService.lockFolder(folder);

  // Main-box unlock with the master recovery key (auto-detect fallback).
  expect(await folderService.unlockFolderWithAutoDetect(folder, recoveryKey)).toBe(true);
  await folderService.lockFolder(folder);

  // Wrong secret fails both slots.
  expect(await folderService.unlockFolderWithAutoDetect(folder, 'wrong-secret')).toBe(false);
});

test('custom folder keeps unique recovery and label', async () => {
  const { addFile, addFolder, folderService } = createTestServices();
  const folder = addFolder('custom-docs');
  addFile(folder, 'note.md', 'hello custom');
  const recoveryKey = await folderService.createEncryptedFolder(folder, 'custom-pass-123', true, undefined, {
    kind: 'custom',
    label: '  Banking   docs ',
  });
  const metadata = await folderService.readFolderMetadata(folder);
  expect(metadata?.passwordKind).toBe('custom');
  expect(metadata?.passwordLabel).toBe('Banking docs');
  expect(await folderService.unlockFolder(folder, 'custom-pass-123')).toBe(true);
  await folderService.lockFolder(folder);
  expect(await folderService.unlockFolder(folder, recoveryKey, true)).toBe(true);
});
