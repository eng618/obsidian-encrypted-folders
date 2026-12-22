import { createTestServices } from '../fixtures/VaultFixture';
test('setup, verify, and wrong-password rejection', async () => {
  const { folderService } = createTestServices();
  expect(folderService.hasMasterPassword()).toBe(false);
  const recoveryKey = await folderService.setupMasterPassword('master-pass-123');
  expect(recoveryKey).toBeTruthy();
  expect(folderService.hasMasterPassword()).toBe(true);
  expect(await folderService.verifyMasterPassword('master-pass-123')).toBe(true);
  expect(await folderService.verifyMasterPassword('wrong')).toBe(false);
  expect(await folderService.verifyMasterRecoveryKey(recoveryKey)).toBe(true);
  expect(await folderService.verifyMasterRecoveryKey('nope')).toBe(false);
  await expect(folderService.setupMasterPassword('another-123')).rejects.toThrow(/already set/);
  await expect(folderService.setupMasterPassword('short')).rejects.toThrow(/already set/);
});

test('setupMasterPassword creates a record with a mac', async () => {
  const { folderService } = createTestServices();
  const recoveryKey = await folderService.setupMasterPassword('master-pass-123');
  const record = folderService.getMasterRecord();
  expect(record).not.toBeNull();
  expect(record!.mac).toBeDefined();
  expect(typeof record!.mac).toBe('string');
  expect(record!.mac!.length).toBeGreaterThan(0);
  expect(record!.iterations).toBe(600000);
  expect(await folderService.verifyMasterPassword('master-pass-123')).toBe(true);
  expect(await folderService.verifyMasterRecoveryKey(recoveryKey)).toBe(true);
});

test('removeMasterPassword is blocked while master folders exist', async () => {
  const { addFile, addFolder, folderService } = createTestServices();
  await folderService.setupMasterPassword('master-pass-123');
  const masterRecoveryKey = await folderService.unwrapMasterRecoveryKey('master-pass-123');
  const folder = addFolder('blocked');
  addFile(folder, 'a.md', 'aaa');
  await folderService.createEncryptedFolder(folder, 'master-pass-123', true, undefined, {
    kind: 'master',
    masterRecoveryKey,
  });
  await expect(folderService.removeMasterPassword('master-pass-123')).rejects.toThrow(/Convert them/);
  await expect(folderService.removeMasterPassword('wrong')).rejects.toThrow(/Incorrect/);
});
