import type { MasterPasswordRecord } from '../../models/PasswordManagement';
import { MASTER_KDF_ITERATIONS, MASTER_VERIFIER_PHRASE } from '../../models/PasswordManagement';
import type { EncryptionService } from '../EncryptionService';
import type { MasterPasswordStore, FolderPasswordSummary } from '../FolderService';
import type { MetadataManager } from '../MetadataManager';
import { macsEqual } from '../MetadataManager';
import { type TelemetrySink } from '../TelemetryService';

export class MasterPasswordService {
  constructor(
    private encryptionService: EncryptionService,
    private metadataManager: MetadataManager,
    private telemetry: TelemetrySink | undefined,
    private store: () => MasterPasswordStore | undefined,
    private listFolderPasswordKinds: () => Promise<FolderPasswordSummary[]>,
  ) {}
  private get masterPasswordStore() {
    return this.store();
  }
  generateRecoveryKey(): string {
    const charset = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let ret = '';
    const bytes = new Uint8Array(32);
    window.crypto.getRandomValues(bytes);
    for (let i = 0; i < 32; i++) {
      ret += charset.charAt(bytes[i] % charset.length);
      if ((i + 1) % 8 === 0 && i < 31) {
        ret += '-';
      }
    }
    return ret;
  }

  // ---------------------------------------------------------------------------
  // Master password lifecycle
  // ---------------------------------------------------------------------------

  hasMasterPassword(): boolean {
    const record = this.masterPasswordStore?.load();
    return record !== null && record !== undefined;
  }

  getMasterRecord(): MasterPasswordRecord | null {
    return this.masterPasswordStore?.load() ?? null;
  }

  requireMasterStore(): MasterPasswordStore {
    const store = this.masterPasswordStore;
    if (!store) {
      throw new Error('Master password storage is not configured.');
    }
    return store;
  }

  private async buildMasterVerifier(
    secret: string,
    salt: Uint8Array,
  ): Promise<{ verifier: string; verifierIV: string }> {
    const { encryptionKey } = await this.encryptionService.deriveSecretKeys(secret, salt);
    const result = await this.encryptionService.encryptWithKey(
      new TextEncoder().encode(MASTER_VERIFIER_PHRASE).buffer,
      encryptionKey,
    );
    return {
      verifier: this.metadataManager.arrayBufferToBase64(result.ciphertext),
      verifierIV: this.metadataManager.arrayBufferToBase64(result.iv),
    };
  }

  async verifyMasterRecord(record: MasterPasswordRecord, password: string): Promise<boolean> {
    try {
      const salt = new Uint8Array(this.metadataManager.base64ToArrayBuffer(record.salt));
      const { encryptionKey, hmacKey } = await this.encryptionService.deriveSecretKeys(password, salt);

      // Verify record integrity before trusting any field, especially iterations.
      if (record.mac !== undefined) {
        const validMac = await this.verifyMasterRecordMac(record, hmacKey);
        if (!validMac) {
          return false;
        }
      }

      // Enforce the iteration floor before any caller trusts record.iterations.
      if (record.iterations < MASTER_KDF_ITERATIONS) {
        return false;
      }

      const ciphertext = new Uint8Array(this.metadataManager.base64ToArrayBuffer(record.verifier));
      const iv = new Uint8Array(this.metadataManager.base64ToArrayBuffer(record.verifierIV));
      const plaintext = await this.encryptionService.decryptWithKey(ciphertext, encryptionKey, iv);
      return new TextDecoder().decode(plaintext) === MASTER_VERIFIER_PHRASE;
    } catch {
      return false;
    }
  }

  /**
   * Computes a constant-time MAC over all master-password-record fields
   * (except `mac` itself) so that tampering with `iterations` or any other
   * parameter is detected before the record is trusted.
   */
  async computeMasterRecordMac(record: MasterPasswordRecord, hmacKey: CryptoKey): Promise<string> {
    const payload = [
      record.salt,
      record.verifier,
      record.verifierIV,
      String(record.iterations),
      record.recoverySalt,
      record.recoveryVerifier,
      record.recoveryVerifierIV,
      record.recoveryKeyEnvelope,
      record.recoveryKeyEnvelopeIV,
      String(record.createdAt),
      String(record.updatedAt),
    ].join(':');
    const mac = await this.encryptionService.computeHmac(hmacKey, new TextEncoder().encode(payload).buffer);
    return this.metadataManager.arrayBufferToBase64(mac);
  }

  private async verifyMasterRecordMac(record: MasterPasswordRecord, hmacKey: CryptoKey): Promise<boolean> {
    if (!record.mac) {
      return false;
    }
    const expected = await this.computeMasterRecordMac(record, hmacKey);
    return macsEqual(expected, record.mac);
  }

  async verifyMasterPassword(password: string): Promise<boolean> {
    const record = this.masterPasswordStore?.load();
    if (!record) {
      return false;
    }
    return this.verifyMasterRecord(record, password);
  }

  async verifyMasterRecoveryKey(recoveryKey: string): Promise<boolean> {
    const record = this.masterPasswordStore?.load();
    if (!record || !record.recoverySalt || !record.recoveryVerifier) {
      return false;
    }
    try {
      const salt = new Uint8Array(this.metadataManager.base64ToArrayBuffer(record.recoverySalt));
      const { encryptionKey } = await this.encryptionService.deriveSecretKeys(recoveryKey, salt);
      const ciphertext = new Uint8Array(this.metadataManager.base64ToArrayBuffer(record.recoveryVerifier));
      const iv = new Uint8Array(this.metadataManager.base64ToArrayBuffer(record.recoveryVerifierIV));
      const plaintext = await this.encryptionService.decryptWithKey(ciphertext, encryptionKey, iv);
      return new TextDecoder().decode(plaintext) === MASTER_VERIFIER_PHRASE;
    } catch {
      return false;
    }
  }

  /**
   * Unwraps the stored master recovery key envelope with the master password.
   * The envelope lets folder creation/convert flows wrap new master folders
   * with the shared recovery key without ever persisting it in plaintext.
   */
  async unwrapMasterRecoveryKey(masterPassword: string): Promise<string> {
    const record = this.masterPasswordStore?.load();
    if (!record) {
      throw new Error('Master password is not set up.');
    }
    const valid = await this.verifyMasterRecord(record, masterPassword);
    if (!valid) {
      throw new Error('Incorrect master password.');
    }
    const salt = new Uint8Array(this.metadataManager.base64ToArrayBuffer(record.salt));
    const { encryptionKey } = await this.encryptionService.deriveSecretKeys(masterPassword, salt);
    const ciphertext = new Uint8Array(this.metadataManager.base64ToArrayBuffer(record.recoveryKeyEnvelope));
    const iv = new Uint8Array(this.metadataManager.base64ToArrayBuffer(record.recoveryKeyEnvelopeIV));
    const plaintext = await this.encryptionService.decryptWithKey(ciphertext, encryptionKey, iv);
    return new TextDecoder().decode(plaintext);
  }

  assertMasterPasswordStrength(password: string): void {
    if (!password || password.length < 8) {
      throw new Error('Master password must be at least 8 characters.');
    }
  }

  async setupMasterPassword(password: string, recoveryKey?: string): Promise<string> {
    const store = this.requireMasterStore();
    if (store.load()) {
      throw new Error('Master password is already set. Use change instead.');
    }
    this.assertMasterPasswordStrength(password);
    const key = recoveryKey?.trim() ? recoveryKey.trim() : this.generateRecoveryKey();

    const salt = this.encryptionService.generateSalt();
    const { verifier, verifierIV } = await this.buildMasterVerifier(password, salt);
    const recoverySalt = this.encryptionService.generateSalt();
    const recoveryBuilt = await this.buildMasterVerifier(key, recoverySalt);

    const { encryptionKey, hmacKey } = await this.encryptionService.deriveSecretKeys(password, salt);
    const envelope = await this.encryptionService.encryptWithKey(new TextEncoder().encode(key).buffer, encryptionKey);

    const now = Date.now();
    const record: MasterPasswordRecord = {
      salt: this.metadataManager.arrayBufferToBase64(salt),
      verifier,
      verifierIV,
      iterations: MASTER_KDF_ITERATIONS,
      recoverySalt: this.metadataManager.arrayBufferToBase64(recoverySalt),
      recoveryVerifier: recoveryBuilt.verifier,
      recoveryVerifierIV: recoveryBuilt.verifierIV,
      recoveryKeyEnvelope: this.metadataManager.arrayBufferToBase64(envelope.ciphertext),
      recoveryKeyEnvelopeIV: this.metadataManager.arrayBufferToBase64(envelope.iv),
      createdAt: now,
      updatedAt: now,
    };
    record.mac = await this.computeMasterRecordMac(record, hmacKey);
    await store.save(record);
    this.telemetry?.trackEvent('master_password_setup', {});
    return key;
  }
  async removeMasterPassword(password: string): Promise<void> {
    const store = this.requireMasterStore();
    const record = store.load();
    if (!record) {
      return;
    }
    if (!(await this.verifyMasterRecord(record, password))) {
      throw new Error('Incorrect master password.');
    }
    const summaries = await this.listFolderPasswordKinds();
    const remaining = summaries.filter((s) => s.kind === 'master');
    if (remaining.length > 0) {
      throw new Error(
        `Cannot remove the master password while ${remaining.length} folder(s) use it: ${remaining.map((s) => s.path).join(', ')}. Convert them to custom passwords first.`,
      );
    }
    await store.save(null);
    this.telemetry?.trackEvent('master_password_removed', {});
  }
}
