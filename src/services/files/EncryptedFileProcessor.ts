import type { TFile, TFolder } from 'obsidian';
import { normalizePath } from 'obsidian';

import type { FolderProcessingOptions, BatchProcessor } from '../BatchProcessor';
import type { EncryptionService } from '../EncryptionService';
import type { FileService } from '../FileService';
import type { EncryptedFileFormat } from './EncryptedFileFormat';

export class EncryptedFileProcessor {
  constructor(
    private encryptionService: EncryptionService,
    private fileService: FileService,
    private batchProcessor: BatchProcessor,
    private format: EncryptedFileFormat,
    private debug: (message: string, data?: unknown) => void,
  ) {}
  private readonly LOCKED_EXTENSION = '.locked';
  /**
   * Per-file processing cap. Encrypt/decrypt transiently holds ~3-4x the
   * file size in memory (plaintext + ciphertext + staged buffers), so
   * fail fast with a clear message instead of risking OOM on huge files.
   */
  private readonly MAX_PROCESSABLE_BYTES = 64 * 1024 * 1024;

  async encryptFolderContents(folder: TFolder, key: CryptoKey, options?: FolderProcessingOptions): Promise<number> {
    const files = this.batchProcessor.collectProcessableFiles(folder, 'encrypt');
    const processedFiles: { originalPath: string; lockedPath: string }[] = [];

    try {
      const results = await this.batchProcessor.processFilesWithLimits(
        folder,
        'encrypt',
        files,
        options,
        async (file) => {
          const lockedPath = normalizePath(file.path + this.LOCKED_EXTENSION);
          const encrypted = await this.encryptFile(file, key);
          if (encrypted) {
            processedFiles.push({ originalPath: file.path, lockedPath });
          }
          return encrypted;
        },
      );
      return results.filter(Boolean).length;
    } catch (error: unknown) {
      this.debug('Encryption failed mid-process, attempting rollback', { error, processedFiles });
      await this.rollbackEncryption(processedFiles, key);
      throw error instanceof Error ? error : new Error(String(error));
    }
  }

  private async rollbackEncryption(
    processedFiles: { originalPath: string; lockedPath: string }[],
    key: CryptoKey,
  ): Promise<void> {
    for (const file of processedFiles) {
      try {
        const lockedFile = this.fileService.getFile(file.lockedPath);
        if (lockedFile) {
          const data = await this.fileService.readBinary(lockedFile);
          const { iv, ciphertext } = this.format.splitMagicBuffer(data);
          const plaintext = await this.encryptionService.decryptWithKey(
            this.format.toBufferView(ciphertext),
            key,
            this.format.toBufferView(iv),
          );
          await this.fileService.writeBinary(file.originalPath, plaintext);
          await this.fileService.deleteFile(lockedFile);
        }

        const tmpPath = normalizePath(`${file.originalPath}${this.LOCKED_EXTENSION}.tmp`);
        const tmpFile = this.fileService.getFile(tmpPath);
        if (tmpFile) {
          await this.fileService.deleteFile(tmpFile);
        }
      } catch (rollbackError: unknown) {
        this.debug('Rollback failed for file', { path: file.originalPath, rollbackError });
      }
    }
  }

  async decryptFolderContents(
    folder: TFolder,
    key: CryptoKey,
    options?: FolderProcessingOptions,
  ): Promise<{ path: string; error: unknown }[]> {
    const files = this.batchProcessor.collectProcessableFiles(folder, 'decrypt');
    const errors: { path: string; error: unknown }[] = [];

    await this.batchProcessor.processFilesWithLimits(folder, 'decrypt', files, options, async (file) => {
      try {
        await this.decryptFile(file, key);
      } catch (error: unknown) {
        this.debug('File decryption error', { path: file.path, error });
        errors.push({ path: file.path, error });
      }
    });

    if (errors.length > 0) {
      this.debug('Folder decryption finished with individual file errors', {
        count: errors.length,
        total: files.length,
      });
      if (errors.length === files.length) {
        const firstErr = errors[0].error;
        throw firstErr instanceof Error
          ? firstErr
          : new Error(`Failed to decrypt all ${files.length} files in folder.`);
      }
    }
    return errors;
  }

  async encryptFile(file: TFile, key: CryptoKey): Promise<boolean> {
    this.assertProcessableSize(file);
    const data = await this.fileService.readBinary(file);
    if (this.format.hasMagic(data)) {
      return false;
    }

    const result = await this.encryptionService.encryptWithKey(data, key);
    const combined = this.format.combineBuffersWithMagic(result.iv, result.ciphertext);
    const tmpPath = normalizePath(`${file.path}${this.LOCKED_EXTENSION}.tmp`);
    const finalPath = normalizePath(`${file.path}${this.LOCKED_EXTENSION}`);

    const tmpFile = await this.fileService.writeBinary(tmpPath, combined);
    // Size check instead of a full read-back: catches truncation without
    // spending a second read per file.
    if (tmpFile.stat.size !== combined.byteLength) {
      await this.deleteFileIfExists(tmpPath);
      throw new Error(`Staging write integrity check failed for file ${file.path}`);
    }

    try {
      // Promote by rename: avoids rewriting the same ciphertext bytes and
      // keeps staging atomicity (tmp exists until the rename completes).
      await this.fileService.renameFile(tmpFile, finalPath);
    } finally {
      // Staging file must never leak, including when the rename throws.
      await this.deleteFileIfExists(tmpPath);
    }

    await this.fileService.shredFile(file);
    return true;
  }

  private async deleteFileIfExists(path: string): Promise<void> {
    const existing = this.fileService.getFile(path);
    if (existing) {
      await this.fileService.deleteFile(existing);
    }
  }

  async decryptFile(file: TFile, key: CryptoKey): Promise<void> {
    this.assertProcessableSize(file);
    const data = await this.fileService.readBinary(file);
    if (!this.format.hasMagic(data)) {
      return;
    }

    let iv: Uint8Array | undefined;
    let ciphertext: Uint8Array | undefined;
    try {
      ({ iv, ciphertext } = this.format.splitMagicBuffer(data));
      const plaintext = await this.encryptionService.decryptWithKey(
        this.format.toBufferView(ciphertext),
        key,
        this.format.toBufferView(iv),
      );

      let newPath = file.path;
      if (newPath.endsWith(this.LOCKED_EXTENSION)) {
        newPath = newPath.slice(0, -this.LOCKED_EXTENSION.length);
      } else {
        newPath = `${newPath}.decrypted`;
      }

      await this.fileService.writeBinary(newPath, plaintext);
      await this.fileService.deleteFile(file);
    } catch (error: unknown) {
      const err = error instanceof Error ? error : new Error(String(error));
      const errorMsg =
        `Failed to decrypt file: ${file.path}\n` +
        `  Error: ${err.name} - ${err.message}\n` +
        `  File Size: ${data.byteLength}\n` +
        `  IV Length: ${iv?.byteLength ?? 0}\n` +
        `  Ciphertext Length: ${ciphertext?.byteLength ?? 0}`;
      this.debug(errorMsg);
      throw new Error(errorMsg, { cause: error });
    }
  }

  private assertProcessableSize(file: TFile): void {
    const size = Math.max(0, file.stat?.size ?? 0);
    if (size > this.MAX_PROCESSABLE_BYTES) {
      const sizeMb = (size / (1024 * 1024)).toFixed(1);
      const limitMb = this.MAX_PROCESSABLE_BYTES / (1024 * 1024);
      throw new Error(
        `File ${file.path} is ${sizeMb} MB, above the ${limitMb} MB per-file limit. ` +
          'Split the file into smaller notes to encrypt it.',
      );
    }
  }
}
