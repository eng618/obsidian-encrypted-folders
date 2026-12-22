import type { MasterPasswordRecord } from '../../models/PasswordManagement';
import { createTestServices } from '../fixtures/VaultFixture';
test('verifyMasterPassword returns false for record with iterations below floor', async () => {
  const { app, encryptionService, fileService, folderService } = createTestServices();
  await folderService.setupMasterPassword('master-pass-123');
  const record = folderService.getMasterRecord();
  expect(record).not.toBeNull();
  // Tamper: lower iterations below the floor, no MAC so floor check is reached.
  const tampered = { ...record!, iterations: 1000, mac: undefined };
  const verifier = new FolderService(encryptionService, fileService, app, {
    masterPasswordStore: {
      load: () => tampered,
      save: async () => {},
    },
  });
  await expect(verifier.verifyMasterPassword('master-pass-123')).resolves.toBe(false);
  // unwrapMasterRecoveryKey throws when verification fails.
  await expect(verifier.unwrapMasterRecoveryKey('master-pass-123')).rejects.toThrow(/Incorrect master password/);
});

test('verifyMasterPassword rejects record with tampered fields (MAC mismatch)', async () => {
  const { app, encryptionService, fileService, folderService } = createTestServices();
  await folderService.setupMasterPassword('master-pass-123');
  const record = folderService.getMasterRecord();
  expect(record).not.toBeNull();
  // Tamper: change recoveryVerifier without recomputing MAC
  const tampered = { ...record!, recoveryVerifier: 'tampered-verifier' };
  const verifier = new FolderService(encryptionService, fileService, app, {
    masterPasswordStore: {
      load: () => tampered,
      save: async () => {},
    },
  });
  await expect(verifier.verifyMasterPassword('master-pass-123')).resolves.toBe(false);
});

test('verifyMasterPassword accepts legacy record without mac', async () => {
  const { app, encryptionService, fileService } = createTestServices();
  const record: MasterPasswordRecord = {
    salt: 'c2FsdA==',
    verifier: 'dmVyaWZpcmVy',
    verifierIV: 'aXY=',
    iterations: 600000,
    recoverySalt: 'cmVjb3ZlcnlTYWx0',
    recoveryVerifier: 'cmVjb3ZlcnlWZXJpZmllcg==',
    recoveryVerifierIV: 'aXY=',
    recoveryKeyEnvelope: 'cmVjb3ZlcktleUVudmVsb3Bl',
    recoveryKeyEnvelopeIV: 'aXY=',
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  const verifier = new FolderService(encryptionService, fileService, app, {
    masterPasswordStore: {
      load: () => record,
      save: async () => {},
    },
  });
  // No mac field, so MAC check is skipped. The verifier won't decrypt correctly
  // with the wrong key material, but the function should not throw on missing mac.
  await expect(verifier.verifyMasterPassword('any-password')).resolves.toBe(false);
});

import { FolderService } from '../../services/FolderService';
