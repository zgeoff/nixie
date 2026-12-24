import type { ActionResult } from '@heynixie/kernel';
import { P, match } from 'ts-pattern';

interface DevicesRefusal {
  readonly kind: 'not-found' | 'needed';
}

export type DevicesAnswer<Value> =
  | { readonly kind: 'done'; readonly value: Value }
  | { readonly kind: 'asked' }
  | {
      readonly kind: 'refused';
      readonly reason: DevicesRefusal['kind'] | 'invalid' | 'denied' | 'failed';
      readonly detail: string;
    };

// What came of an action on a browser or a passkey, in the host contract's words.
export function toDevicesAnswer<Value>(
  result: ActionResult<Value, DevicesRefusal>,
): DevicesAnswer<Value> {
  if (result.kind === 'done') {
    return { kind: 'done', value: result.value };
  }

  return match(result)
    .returnType<DevicesAnswer<Value>>()
    .with({ kind: 'asked' }, () => ({ kind: 'asked' }))
    .with({ kind: 'refused' }, (refused) => ({
      kind: 'refused',
      reason: refused.refusal.kind,
      detail: refused.sentence ?? refused.refusal.kind,
    }))
    .with({ kind: 'invalid' }, (invalid) => ({
      kind: 'refused',
      reason: 'invalid',
      detail: invalid.issues.map((issue) => issue.message).join('; '),
    }))
    .with({ kind: 'denied' }, (denied) => ({
      kind: 'refused',
      reason: 'denied',
      detail: denied.reason.text,
    }))
    .with({ kind: 'failed' }, (failed) => ({
      kind: 'refused',
      reason: 'failed',
      detail: failed.reason,
    }))
    .with({ kind: 'stopped' }, () => ({
      kind: 'refused',
      reason: 'failed',
      detail: 'nixie stopped before it answered. Look at the list before you try again',
    }))
    .with(P._, (other) => {
      throw new Error(`a devices command answered ${other.kind}`);
    })
    .exhaustive();
}
