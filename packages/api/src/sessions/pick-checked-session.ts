import type { CallResult } from '@heynixie/core';
import { z } from 'zod';

const checkedSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('live'), sessionID: z.string() }),
  z.object({ kind: z.literal('refused') }),
]);

export type CheckedSession =
  | { readonly kind: 'live'; readonly sessionID: string }
  | { readonly kind: 'refused' }
  | { readonly kind: 'stopped' }
  | { readonly kind: 'failed'; readonly reason: string };

// What a devices.check answer says about the session. Only the feature's own refusal means the
// session is gone: a stopping host, or a check that a rule held, denied or failed, says nothing
// about it.
export function pickCheckedSession(result: CallResult<unknown>): CheckedSession {
  if (result.kind === 'stopped') {
    return { kind: 'stopped' };
  }

  if (result.kind !== 'done') {
    return { kind: 'failed', reason: `devices.check answered ${result.kind}` };
  }

  const checked = checkedSchema.safeParse(result.value);

  return checked.success
    ? checked.data
    : { kind: 'failed', reason: 'devices.check answered an unknown shape' };
}
