# Folder workflows

The integration suites under `src/test/integration` use real Web Crypto with an in-memory Obsidian vault. Use `createTestServices` to inject service overrides, simulate a failed settings save or emit a vault event. The compatibility test reads a synthetic locked folder generated on cde3542. Keep that fixture unchanged when testing format compatibility.

At cde3542 the original 147 tests took 49.60 seconds with coverage. Statements reached 86.18%, branches 75.57%, functions 88.10% and lines 86.34% with UI and models excluded. The production bundle measured 99.87 kB (25.22 kB gzip).

The UI owns reprocessing prompts and dismissal state. Service modules cannot depend on UI code. The validation script checks runtime imports for cycles.

FolderRegistry owns normalized discovery, parent lookup and debounced scans. FolderReadme renders the locked-folder instructions without vault access.

FolderSession owns non-extractable handles and transition listeners. FolderStatusService caches counts by normalized path. Structural events invalidate related paths, while ordinary edits only record activity. Prompt dismissal affects only the coordinator.

EncryptedFileFormat handles the existing ENC! header and buffer layout. EncryptedFileProcessor stages and promotes writes, restores payloads and rolls back interrupted batches. BatchProcessor selects eligible files for both warning counts and encryption.

MasterPasswordService handles master setup, verification and removal. MasterPasswordRotation stages metadata snapshots, restores failed rotations and clears committed previous wraps. FolderPasswordService selects credentials and handles conversions, custom passwords and labels. MetadataManager and EncryptionService retain the existing formats and cryptography.

FolderLifecycle reserves a folder before processing and releases it in finally. Password and recovery unlock share the same restoration sequence. The facade preserves boolean methods and exposes typed outcomes to prompts so operational errors can be retried independently of credentials.

PasswordPromptSession owns prompt construction and disposal. Its credential session exposes submission and disposal only. PasswordModal serializes verification and retry delays across keyboard and button input. Folder and password menu actions live in separate modules, as do the settings definitions.
