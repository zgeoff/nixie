import type { ActionResult } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import type { ConversionResult } from '../extension/types.ts';

// What a conversion act reports: the kernel's result in the importer's terms, keeping each refusal's
// reason. A conversion host holds sends and asks no one to approve, so any other end is a refusal.
export function pickConversionResult(result: ActionResult): ConversionResult {
  return match(result)
    .returnType<ConversionResult>()
    .with({ kind: 'done' }, (done) => ({ kind: 'done', value: done.value }))
    .with({ kind: 'asked' }, (asked) => ({ kind: 'asked', questionShortID: asked.shortID }))
    .with({ kind: 'refused' }, (refused) => ({
      kind: 'refused',
      detail: refused.sentence ?? JSON.stringify(refused.refusal),
    }))
    .with({ kind: 'denied' }, (denied) => ({
      kind: 'denied',
      detail: JSON.stringify(denied.reason),
    }))
    .with({ kind: 'invalid' }, (invalid) => ({
      kind: 'invalid',
      detail: JSON.stringify(invalid.issues),
    }))
    .with({ kind: 'failed' }, (failed) => ({
      kind: 'refused',
      detail: `the action failed: ${failed.reason}`,
    }))
    .with(
      { kind: 'rejected' },
      { kind: 'withdrawn' },
      { kind: 'expired' },
      { kind: 'sending' },
      { kind: 'sent' },
      { kind: 'unreachable' },
      { kind: 'revoked' },
      { kind: 'stopped' },
      { kind: 'diverged' },
      (other) => ({
        kind: 'refused',
        detail: `the action ended as ${other.kind}, which a conversion never expects`,
      }),
    )
    .exhaustive();
}
