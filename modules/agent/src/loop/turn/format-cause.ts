import { match } from 'ts-pattern';
import type { FailureKind } from '../../types.ts';

// Why a model request failed, as the end of a sentence about it.
export function formatCause(cause: FailureKind | 'restart'): string {
  return match(cause)
    .with('auth', () => 'because the provider refused the credential')
    .with('restart', () => 'because nixie restarted')
    .otherwise((kind) => `with ${kind}`);
}
