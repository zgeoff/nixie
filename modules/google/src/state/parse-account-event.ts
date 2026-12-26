import { parseStored } from '@heynixie/kernel';
import type { EventEnvelope } from '@heynixie/kernel';
import { z } from 'zod';
import { ACCOUNT_KINDS, RUN_TOLD_KIND } from '../constants.ts';
import { permissionsSchema } from './permissions-schema.ts';

const signedInClear = z.object({
  signIn: z.string().min(1),
  signInRef: z.string().min(1),
  identityDigest: z.string().min(1),
  actionID: z.string().min(1).nullable(),
  scopes: z.array(z.string()),
  endsAtMs: z.int().nullable(),
});

const changedClear = z.object({
  now: z.enum(['working', 'failing', 'ended', 'off', 'on']),
  why: z.enum(['denied', 'refused', 'busy', 'no-answer']).nullable(),
  lastWorkedAtMs: z.int().nullable(),
});

const checkedClear = z.object({ permissions: permissionsSchema });
const runToldClear = z.object({ runID: z.string().min(1), isBroken: z.boolean() });

// What an event of an account says in the clear. Throws UnreadableEventError for a shape that nixie
// never writes.
export function parseAccountEvent(event: Pick<EventEnvelope, 'clear' | 'kind'>) {
  const clear = event.clear;
  const kind = event.kind;

  if (kind === ACCOUNT_KINDS.signedIn) {
    return { is: 'signed-in', ...parseStored(kind, signedInClear, clear) } as const;
  }

  if (kind === ACCOUNT_KINDS.changed) {
    return { is: 'changed', ...parseStored(kind, changedClear, clear) } as const;
  }

  if (kind === ACCOUNT_KINDS.checked) {
    return { is: 'checked', ...parseStored(kind, checkedClear, clear) } as const;
  }

  return kind === RUN_TOLD_KIND
    ? ({ is: 'run-told', ...parseStored(kind, runToldClear, clear) } as const)
    : ({ is: 'call-failed' } as const);
}
