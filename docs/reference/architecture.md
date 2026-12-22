# Architecture

> Quadrant: **Reference**. Audience: contributors. Entry point: `main.ts`.

## Services (`src/services/`)

| Module                                                         | Owns                                                                                                                                        |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `FolderService`                                                | Public facade, dependency construction and auto-lock coordination.                                                                          |
| `folders/FolderRegistry`                                       | Normalized discovery, lookup and synchronization.                                                                                           |
| `folders/FolderSession`                                        | Non-extractable handles, path changes and operation ownership.                                                                              |
| `folders/FolderStatusService`                                  | Cached runtime status and plaintext counts.                                                                                                 |
| `folders/FolderLifecycle`                                      | Creation, locking, restoration, reprocessing, reconciliation and safe removal.                                                              |
| `folders/FolderReadme`                                         | Locked folder instructions.                                                                                                                 |
| `files/EncryptedFileProcessor` and `EncryptedFileFormat`       | Binary layout, staged writes, rollback and restoration.                                                                                     |
| `passwords/MasterPasswordService` and `MasterPasswordRotation` | Verification, recovery, rotation snapshots and cleanup.                                                                                     |
| `passwords/FolderPasswordService`                              | Credential selection, labels, conversions and custom passwords.                                                                             |
| `EncryptionService`                                            | Web Crypto primitives: PBKDF2 split-derivation, AES-GCM, HMAC, master-key generate/export/import, per-modal `KeyDerivationCache`.           |
| `MetadataManager`                                              | Metadata schema v3: strict parse/validate, MAC compute/verify (constant-time), state transitions with capped errors.                        |
| `FileService`                                                  | Vault I/O seam: binary read/write, rename promotion, single-pass overwrite, shred-then-trash, file lookup and adapter listing.              |
| `BatchProcessor`                                               | Folder traversal, bounded-parallel execution (3 files / 64MB), progress reporting, abort handling. Takes protected filenames, not closures. |
| `AutoLockManager`                                              | Pure time math: per-folder activity timestamps, expiry, countdowns.                                                                         |
| `TelemetryService`                                             | Anonymous OpenPanel ingest: allowlisted events, queue cap, timeout, one gateway retry, build-time project client id and secret.             |

## UI (`src/ui/`) and events (`src/events/`)

| Module                                   | Owns                                                                                                   |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `flows/LockedFolderReprocessCoordinator` | Prompt scheduling and dismissal for newly added plaintext.                                             |
| `flows/PasswordPromptSession`            | Credential prompt lifecycle and retryable errors.                                                      |
| `settings/`                              | Settings tab and security and password sections.                                                       |
| `menus/PasswordMenuHandler`              | Password management and conversion actions.                                                            |
| `menus/FolderMenuHandler`                | Context-menu factory for encrypt/unlock/recovery/remove, with per-modal derivation caches.             |
| `IdleLockController`                     | Status bar countdown, inactivity warnings, background/idle lock execution.                             |
| `ProcessingRunner`                       | Blocking progress modal + abort wiring shared by long operations.                                      |
| `ExplorerIndicators`                     | Folder icon classes, coalesced via `scheduleExplorerIndicators`.                                       |
| `EventSubscriptions`                     | All vault/workspace/DOM subscriptions in one place.                                                    |
| Modals                                   | `PasswordModal` (backoff), `RecoveryKeyModal`, `RemovalModal` (typed confirmation), `ProcessingModal`. |

## Models and utils

- `src/models/Settings.ts` — settings shape, defaults, sanitization, telemetry-ID generation.
- `src/models/FolderState.ts` — metadata and lifecycle types.
- `src/utils/abort.ts` — single abort-error helpers.

## Key lifecycle

FolderSession keeps non-extractable handles while a folder is unlocked. Renaming moves the session. Locking or removing the folder releases its handle. Password prompts submit secrets through an opaque credential session and dispose of the derivation cache on close.

See [folder workflows](../explanation/architecture.md) for testing and validation details.
