import { TFolder } from 'obsidian';

import type { FolderMetadata } from '../../models/FolderState';
import type { MasterPasswordRecord } from '../../models/PasswordManagement';
import { MASTER_KDF_ITERATIONS, MASTER_VERIFIER_PHRASE } from '../../models/PasswordManagement';
import type { EncryptionService } from '../EncryptionService';
import type { FileService } from '../FileService';
import type { MasterPasswordChangeResult } from '../FolderService';
import type { MetadataManager } from '../MetadataManager';
import { bucketCount, type TelemetrySink } from '../TelemetryService';
import type { FolderPasswordService } from './FolderPasswordService';
import type { MasterPasswordService } from './MasterPasswordService';

export class MasterPasswordRotation {
  constructor(
    private encryptionService: EncryptionService,
    private metadataManager: MetadataManager,
    private telemetry: TelemetrySink | undefined,
    private fileService: FileService,
    private debug: (message: string, data?: unknown) => void,
    private master: MasterPasswordService,
    private passwords: FolderPasswordService,
  ) {}
  private async masterVerifierMatches(record: MasterPasswordRecord, encryptionKey: CryptoKey): Promise<boolean> {
    try {
      const ciphertext = new Uint8Array(this.metadataManager.base64ToArrayBuffer(record.verifier));
      const iv = new Uint8Array(this.metadataManager.base64ToArrayBuffer(record.verifierIV));
      const plaintext = await this.encryptionService.decryptWithKey(ciphertext, encryptionKey, iv);
      return new TextDecoder().decode(plaintext) === MASTER_VERIFIER_PHRASE;
    } catch {
      return false;
    }
  }

  private async encryptKnownPhrase(
    encryptionKey: CryptoKey,
    phrase: string,
  ): Promise<{ verifier: string; verifierIV: string }> {
    const result = await this.encryptionService.encryptWithKey(new TextEncoder().encode(phrase).buffer, encryptionKey);
    return {
      verifier: this.metadataManager.arrayBufferToBase64(result.ciphertext),
      verifierIV: this.metadataManager.arrayBufferToBase64(result.iv),
    };
  }

  private async decryptRecoveryEnvelope(record: MasterPasswordRecord, encryptionKey: CryptoKey): Promise<string> {
    const ciphertext = new Uint8Array(this.metadataManager.base64ToArrayBuffer(record.recoveryKeyEnvelope));
    const iv = new Uint8Array(this.metadataManager.base64ToArrayBuffer(record.recoveryKeyEnvelopeIV));
    const plaintext = await this.encryptionService.decryptWithKey(ciphertext, encryptionKey, iv);
    return new TextDecoder().decode(plaintext);
  }

  private stripPreviousPasswordWrap(metadata: FolderMetadata): FolderMetadata {
    return {
      ...metadata,
      previousSalt: undefined,
      previousIterations: undefined,
      previousWrappedMasterKey: undefined,
      previousMasterKeyIV: undefined,
      previousMac: undefined,
    };
  }

  /**
   * Drops previous password wraps once the saved master record uses the
   * same salt as the folder's current wrap. Safe to retry: a crash between
   * the settings save and this delete leaves both passwords working.
   */
  async clearCommittedPreviousWraps(): Promise<{ remaining: number }> {
    const record = this.master.getMasterRecord();
    if (!record?.salt) {
      return { remaining: 0 };
    }

    let remaining = 0;
    const summaries = await this.passwords.listFolderPasswordKinds();
    for (const summary of summaries) {
      if (summary.kind !== 'master') {
        continue;
      }
      const folder = this.fileService.getAbstractFileByPath(summary.path);
      if (!(folder instanceof TFolder)) {
        continue;
      }
      let metadata: FolderMetadata | null;
      try {
        metadata = await this.metadataManager.readMetadata(folder);
      } catch {
        remaining += 1;
        continue;
      }
      if (!metadata || !this.passwords.hasPreviousPasswordWrap(metadata)) {
        continue;
      }
      if (metadata.salt !== record.salt) {
        remaining += 1;
        continue;
      }
      try {
        await this.metadataManager.writeMetadata(folder.path, this.stripPreviousPasswordWrap(metadata));
      } catch {
        remaining += 1;
      }
    }
    return { remaining };
  }

  private async restoreMetadataSnapshots(
    snapshots: { folder: TFolder; metadata: FolderMetadata }[],
  ): Promise<string[]> {
    const failed: string[] = [];
    for (const snapshot of snapshots) {
      try {
        await this.metadataManager.writeMetadata(snapshot.folder.path, snapshot.metadata);
      } catch {
        failed.push(snapshot.folder.path);
      }
    }
    return failed;
  }

  /**
   * Rotates the master password and bulk re-wraps every master-kind folder.
   * Only the small wrapped-key blobs are re-encrypted; file contents are
   * untouched and folders may stay locked throughout.
   */
  async changeMasterPassword(oldPassword: string, newPassword: string): Promise<MasterPasswordChangeResult> {
    const store = this.master.requireMasterStore();
    const record = store.load();
    if (!record) {
      throw new Error('Master password is not set up.');
    }
    this.master.assertMasterPasswordStrength(newPassword);

    const oldSalt = new Uint8Array(this.metadataManager.base64ToArrayBuffer(record.salt));
    const { encryptionKey: oldKey } = await this.encryptionService.deriveSecretKeys(oldPassword, oldSalt);
    if (!(await this.masterVerifierMatches(record, oldKey))) {
      throw new Error('Incorrect current master password.');
    }
    const recoveryKey = await this.decryptRecoveryEnvelope(record, oldKey);

    const summaries = await this.passwords.listFolderPasswordKinds();
    const masterPaths = summaries.filter((s) => s.kind === 'master').map((s) => s.path);

    // One salt for this rotation. Each wrap still uses a fresh IV.
    // Per-folder salts return on the next convert or custom-password change.
    const newSaltBytes = this.encryptionService.generateSalt();
    const newSalt = this.metadataManager.arrayBufferToBase64(newSaltBytes);
    const { encryptionKey: newKey, hmacKey: newHmac } = await this.encryptionService.deriveSecretKeys(
      newPassword,
      newSaltBytes,
    );

    const snapshots: { folder: TFolder; metadata: FolderMetadata }[] = [];
    const errors: { path: string; error: unknown }[] = [];
    const unrestoredWrites: string[] = [];
    for (const path of masterPaths) {
      const folder = this.fileService.getAbstractFileByPath(path);
      if (!(folder instanceof TFolder)) {
        continue;
      }
      let metadata: FolderMetadata | null = null;
      try {
        metadata = await this.metadataManager.readMetadata(folder);
        if (!metadata) {
          throw new Error('Missing metadata.');
        }
        const snapshot = metadata;
        const { masterKeyRaw } = await this.passwords.getMasterKeyFromSecret(metadata, oldPassword, false);
        const rewrapped = await this.encryptionService.encryptWithKey(masterKeyRaw, newKey);
        const next: FolderMetadata = {
          ...metadata,
          salt: newSalt,
          iterations: MASTER_KDF_ITERATIONS,
          wrappedMasterKey: this.metadataManager.arrayBufferToBase64(rewrapped.ciphertext),
          masterKeyIV: this.metadataManager.arrayBufferToBase64(rewrapped.iv),
          previousSalt: metadata.salt,
          previousIterations: metadata.iterations,
          previousWrappedMasterKey: metadata.wrappedMasterKey,
          previousMasterKeyIV: metadata.masterKeyIV,
          previousMac: metadata.mac,
        };
        next.mac = await this.metadataManager.computeMetadataMacWithKey(next, newHmac);
        try {
          await this.metadataManager.writeMetadata(folder.path, next);
          snapshots.push({ folder, metadata: snapshot });
        } catch (writeError: unknown) {
          try {
            await this.metadataManager.writeMetadata(folder.path, snapshot);
          } catch (restoreError: unknown) {
            unrestoredWrites.push(path);
            this.debug('master rotation restore after failed write failed', { path, error: String(restoreError) });
          }
          throw writeError;
        }
      } catch (error: unknown) {
        errors.push({ path, error });
        this.debug('master rotation failed for folder', { path, error: String(error) });
      }
    }

    if (errors.length > 0) {
      const unrestored = [...unrestoredWrites, ...(await this.restoreMetadataSnapshots(snapshots))];
      const failedPaths = errors.map((entry) => entry.path).join(', ');
      const restoreNote =
        unrestored.length > 0
          ? ` Could not restore: ${unrestored.join(', ')}. The recovery key still opens those folders.`
          : ' Rewritten folders were restored.';
      throw new Error(`Master password was not changed. Failed: ${failedPaths}.${restoreNote}`);
    }

    const { verifier, verifierIV } = await this.encryptKnownPhrase(newKey, MASTER_VERIFIER_PHRASE);
    const envelope = await this.encryptionService.encryptWithKey(new TextEncoder().encode(recoveryKey).buffer, newKey);
    const rotatedRecord: MasterPasswordRecord = {
      ...record,
      salt: newSalt,
      verifier,
      verifierIV,
      iterations: MASTER_KDF_ITERATIONS,
      recoveryKeyEnvelope: this.metadataManager.arrayBufferToBase64(envelope.ciphertext),
      recoveryKeyEnvelopeIV: this.metadataManager.arrayBufferToBase64(envelope.iv),
      updatedAt: Date.now(),
    };
    rotatedRecord.mac = await this.master.computeMasterRecordMac(rotatedRecord, newHmac);
    try {
      await store.save(rotatedRecord);
    } catch (error: unknown) {
      const unrestored = await this.restoreMetadataSnapshots(snapshots);
      const reason = error instanceof Error ? error.message : String(error);
      const restoreNote =
        unrestored.length > 0
          ? ` Could not restore: ${unrestored.join(', ')}. The recovery key still opens those folders.`
          : ' Folder wraps were restored.';
      throw new Error(`Master password was not changed.${restoreNote} Settings save failed: ${reason}`, {
        cause: error,
      });
    }

    const cleanup = await this.clearCommittedPreviousWraps();
    this.telemetry?.trackEvent('master_password_changed', { folder_count_bucket: bucketCount(masterPaths.length) });
    return {
      rotated: snapshots.length,
      total: masterPaths.length,
      previousWrapsRemaining: cleanup.remaining,
    };
  }
}
