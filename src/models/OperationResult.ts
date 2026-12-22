export type OperationResult =
  | { kind: 'complete' }
  | { kind: 'partial'; remaining: number }
  | {
      kind: 'incorrect-credentials' | 'metadata-unavailable' | 'sync-incomplete' | 'cancelled' | 'conflict' | 'failed';
    };

export function completed(result: OperationResult): boolean {
  return result.kind === 'complete' || result.kind === 'partial';
}
