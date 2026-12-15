import { EncryptionService, KeyDerivationCache } from '../services/EncryptionService';

describe('EncryptionService', () => {
  let service: EncryptionService;

  beforeEach(() => {
    service = new EncryptionService();
  });

  test('should derive a key from password and salt', async () => {
    const password = 'test-password';
    const salt = service.generateSalt();
    const key = await service.deriveKey(password, salt);
    expect(key).toBeDefined();
    expect(key.type).toBe('secret');
  });

  test('should encrypt and decrypt data correctly', async () => {
    const password = 'test-password';
    const data = new TextEncoder().encode('Hello world').buffer;

    const result = await service.encrypt(data, password);
    expect(result.ciphertext).toBeDefined();
    expect(result.iv).toHaveLength(12);
    expect(result.salt).toHaveLength(16);

    const decrypted = await service.decrypt(result.ciphertext, password, result.iv, result.salt);
    const decryptedText = new TextDecoder().decode(decrypted);
    expect(decryptedText).toBe('Hello world');
  });

  test('should encrypt and decrypt with a pre-derived key', async () => {
    const password = 'test-password';
    const salt = service.generateSalt();
    const key = await service.deriveKey(password, salt);

    const data = new TextEncoder().encode('Secret message').buffer;
    const result = await service.encryptWithKey(data, key);

    const decrypted = await service.decryptWithKey(result.ciphertext, key, result.iv as BufferSource);
    const decryptedText = new TextDecoder().decode(decrypted);
    expect(decryptedText).toBe('Secret message');
  });

  test('should fail decryption with incorrect password', async () => {
    const password = 'correct-password';
    const wrongPassword = 'wrong-password';
    const data = new TextEncoder().encode('Private data').buffer;

    const result = await service.encrypt(data, password);

    await expect(service.decrypt(result.ciphertext, wrongPassword, result.iv, result.salt)).rejects.toThrow(
      /operation failed/i,
    );
  });

  test('should generate master key and export/import it', async () => {
    const masterKey = await service.generateMasterKey(true);
    const exported = await service.exportKey(masterKey);
    const imported = await service.importKey(exported);

    const data = new TextEncoder().encode('Master secret').buffer;
    const subResult = await service.encryptWithKey(data, masterKey);
    const decrypted = await service.decryptWithKey(subResult.ciphertext, imported, subResult.iv as BufferSource);

    expect(new TextDecoder().decode(decrypted)).toBe('Master secret');
  });

  test('should generate non-extractable master key by default', async () => {
    const masterKey = await service.generateMasterKey();
    expect(masterKey.extractable).toBe(false);
    await expect(service.exportKey(masterKey)).rejects.toThrow(/not extractable/i);
  });

  test('deriveSecretKeys splits one KDF into independent encryption and MAC keys', async () => {
    const salt = service.generateSalt();
    const { encryptionKey, hmacKey } = await service.deriveSecretKeys('test-password', salt);

    const data = new TextEncoder().encode('Split secret').buffer;
    const encrypted = await service.encryptWithKey(data, encryptionKey);
    const decrypted = await service.decryptWithKey(encrypted.ciphertext, encryptionKey, encrypted.iv);
    expect(new TextDecoder().decode(decrypted)).toBe('Split secret');

    const payload = new TextEncoder().encode('payload').buffer;
    const mac = await service.computeHmac(hmacKey, payload);
    expect(await service.verifyHmac(hmacKey, mac, payload)).toBe(true);

    // Keys are domain-separated: cross-use must fail.
    const wrongKeyUsage = /unable to use this key|algorithm mismatch|not valid for the provided key/i;
    await expect(service.computeHmac(encryptionKey, payload)).rejects.toThrow(wrongKeyUsage);
    await expect(service.encryptWithKey(data, hmacKey)).rejects.toThrow(wrongKeyUsage);
  });

  test('KeyDerivationCache reuses derivations within a session and clears on demand', async () => {
    let deriveCalls = 0;
    const cache = new KeyDerivationCache(async (password, salt) => {
      deriveCalls += 1;
      return service.deriveSecretKeys(password, salt);
    });
    const salt = service.generateSalt();

    const first = await cache.deriveSecretKeys('same-password', salt);
    const second = await cache.deriveSecretKeys('same-password', salt);
    expect(second).toBe(first);
    expect(deriveCalls).toBe(1);

    await cache.deriveSecretKeys('other-password', salt);
    expect(deriveCalls).toBe(2);

    cache.clear();
    await cache.deriveSecretKeys('same-password', salt);
    expect(deriveCalls).toBe(3);
  });

  test('wrapMasterKeyPQC throws because PQC is not yet implemented', async () => {
    const masterKey = new Uint8Array([1, 2, 3]).buffer;
    const publicKey = new Uint8Array([4, 5, 6]).buffer;
    await expect(service.wrapMasterKeyPQC(masterKey, publicKey)).rejects.toThrow(/not yet implemented/);
  });

  test('unwrapMasterKeyPQC throws because PQC is not yet implemented', async () => {
    const ciphertext = new Uint8Array([1, 2, 3]).buffer;
    const privateKey = new Uint8Array([4, 5, 6]).buffer;
    await expect(service.unwrapMasterKeyPQC(ciphertext, privateKey)).rejects.toThrow(/not yet implemented/);
  });
});
