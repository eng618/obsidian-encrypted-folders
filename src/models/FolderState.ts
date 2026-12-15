export interface EncryptedFileInfo {
  originalPath: string;
  encryptedPath: string;
  timestamp: number;
}

export type FolderLifecycleState = 'locked' | 'unlocked' | 'locking' | 'unlocking' | 'error';

export interface FolderMetadata {
  version: number;
  schemaVersion: number;
  id: string; // Unique identifier for the encrypted folder
  encryptionMethod: 'AES-256-GCM';
  kdfMethod: 'PBKDF2-SHA256';
  salt: string; // Base64 encoded salt for password KDF
  iterations: number; // KDF iterations
  lockFile: string; // Name of the lock file usually inside the folder
  testToken: string; // Encrypted known value to verify password
  wrappedMasterKey: string; // Master key encrypted with password-derived key
  masterKeyIV: string; // IV for master key wrapping
  recoverySalt?: string; // Salt for recovery key KDF
  wrappedMasterKeyRecovery?: string; // Master key encrypted with recovery-derived key
  recoveryIV?: string; // IV for recovery key wrapping
  expectedLockedFiles?: number; // Number of .locked payload files expected when folder is locked
  mac?: string; // Base64 encoded HMAC for password metadata verification
  recoveryMac?: string; // Base64 encoded HMAC for recovery key metadata verification
  passwordKind?: 'master' | 'custom'; // Which password protects this folder (v3+)
  passwordLabel?: string; // Plaintext title for custom passwords (v3+, never a secret)
  wrappedMasterKeyMasterRecovery?: string; // Folder master key wrapped with shared master recovery key
  masterRecoveryIV?: string; // IV for the shared master recovery wrapping
  masterRecoveryMac?: string; // HMAC for the shared master recovery wrapping
  /**
   * Post-quantum key encapsulation method used to wrap the master key.
   * Present only when a PQC wrap exists alongside the classical AES wrap.
   * Hybrid design: both wraps protect the same master key; either can unwrap it.
   * Example: 'ML-KEM-768'. Not yet implemented; reserved for Tier 2.
   */
  pqcMethod?: string;
  /**
   * PQC encapsulation ciphertext (Base64). Used with the PQC private key to
   * recover the shared secret that unwraps wrappedMasterKeyPQC.
   */
  pqcCiphertext?: string;
  /**
   * PQC public key (Base64) used for encapsulation. Stored so decapsulation
   * can be performed with the corresponding private key derived from the password.
   */
  pqcPublicKey?: string;
  /**
   * Salt (Base64) for deriving the AES wrapping key from the PQC shared secret.
   */
  pqcSalt?: string;
  /**
   * KDF iterations for deriving the AES wrapping key from the PQC shared secret.
   */
  pqcIterations?: number;
  /**
   * Master key wrapped with the PQC-derived AES key (Base64).
   */
  wrappedMasterKeyPQC?: string;
  /**
   * IV (Base64) for the PQC-derived AES wrapping.
   */
  pqcIV?: string;
  /**
   * HMAC (Base64) for the PQC wrap metadata verification.
   */
  pqcMac?: string;
  /**
   * Previous password wrap. Present only while a master-password rotation
   * has rewritten the current wrap and the new verifier is not yet durable,
   * or until the cleanup write finishes. Not a long-term second password.
   */
  previousSalt?: string;
  previousIterations?: number;
  previousWrappedMasterKey?: string;
  previousMasterKeyIV?: string;
  previousMac?: string;
  state?: FolderLifecycleState;
  lastTransitionAt?: number;
  lastError?: string;
}

export interface FolderState {
  path: string;
  isLocked: boolean;
  lifecycleState: FolderLifecycleState;
  metadata?: FolderMetadata;
  files: EncryptedFileInfo[];
}
