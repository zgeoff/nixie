import type { Next } from '@heynixie/script-replay';
import { match } from 'ts-pattern';

// Why a replay ends its script for good.
export function pickStopReason(
  next: Extract<Next, { readonly kind: 'stuck' | 'changed-path' | 'limit' | 'broke' }>,
): string {
  return match(next)
    .with({ kind: 'stuck' }, () => 'it waits for something that never comes')
    .with(
      { kind: 'changed-path' },
      (changed) =>
        `it took another path when it went on (changed-path): it no longer makes call ${String(changed.count)} of ${changed.operation}, which it had an answer to`,
    )
    .with({ kind: 'limit', limit: 'time' }, () => 'it computed for more than 1 second at a stretch')
    .with({ kind: 'limit', limit: 'memory' }, () => 'it needed more than 64 MB of memory')
    .with(
      { kind: 'limit', limit: 'result' },
      () => 'it returned more than 100,000 characters. Return only what you need to read',
    )
    .with(
      { kind: 'limit', limit: 'nesting' },
      () => 'it returned a value, or gave one to a call, that nests about 100 levels deep or more',
    )
    .with({ kind: 'broke' }, () => 'the engine that runs it broke twice')
    .exhaustive();
}
