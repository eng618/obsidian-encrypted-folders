export type FolderStatus = Readonly<
  | { kind: 'unencrypted' | 'processing' | 'unlocked' | 'locked' | 'error'; count: 0 }
  | { kind: 'partially-encrypted'; count: number }
>;
export function plaintextLabel(count: number) {
  return `${count} unencrypted ${count === 1 ? 'file' : 'files'}`;
}
