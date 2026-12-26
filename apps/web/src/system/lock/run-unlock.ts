import type { ContractOutputs } from '@heynixie/contract';
import { P, match } from 'ts-pattern';
import { describeUnfinished } from '../errors/describe-request-error.ts';
import type { TapOptions } from '../passkeys/types.ts';
import type { NixieClient } from '../types.ts';
import type { BrowserLock } from './types.ts';

// What nixie asked of a passkey for one lock, kept for a browser that opens the sheet only at a press.
export interface AskedUnlock {
  readonly kind: 'asked';
  readonly lockNumber: number;
  readonly options: TapOptions;
  readonly lapsesAtMs: number;
}

export type UnlockEnd =
  | { readonly kind: 'open' }
  | { readonly kind: 'needs-press'; readonly asked: AskedUnlock }
  | { readonly kind: 'closed'; readonly reason: string };

// Opens this browser with one passkey tap, for the lock as it stands when you press.
export async function runUnlock(
  nixie: NixieClient,
  lock: BrowserLock,
  kept: AskedUnlock | null,
): Promise<UnlockEnd> {
  const lockNumber = lock.readLockNumber();

  if (lockNumber === null) {
    return { kind: 'closed', reason: 'nixie has not said how the lock stands. Try again.' };
  }

  const isKept = kept !== null && kept.lockNumber === lockNumber && nixie.now() < kept.lapsesAtMs;
  const asked = isKept ? kept : await askUnlock(nixie, lockNumber);

  if (asked.kind === 'closed') {
    return asked;
  }

  const prompted = await nixie.passkeys.prompts.tap(asked.options);

  if (prompted.kind === 'needs-press') {
    return { kind: 'needs-press', asked };
  }

  if (prompted.kind !== 'answered') {
    return {
      kind: 'closed',
      reason:
        prompted.kind === 'cancelled'
          ? 'You closed the passkey sheet, so this browser stays locked.'
          : 'This browser could not use a passkey, so it stays locked.',
    };
  }

  const askedAtMs = nixie.now();

  const answer = await nixie.client.session.unlock({ lockNumber, evidence: prompted.response });

  if ('lock' in answer) {
    lock.settle(answer.lock, askedAtMs);
  }

  return answer.kind === 'open'
    ? { kind: 'open' }
    : { kind: 'closed', reason: describeRefusal(answer.why) };
}

type Closed = Extract<UnlockEnd, { kind: 'closed' }>;

async function askUnlock(nixie: NixieClient, lockNumber: number): Promise<AskedUnlock | Closed> {
  const askedAtMs = nixie.now();

  const answer = await nixie.client.session.askTap({ purpose: { kind: 'unlock', lockNumber } });

  return match(answer)
    .with({ kind: 'asked' }, (asked) => ({
      kind: 'asked' as const,
      lockNumber,
      options: asked.options,
      lapsesAtMs: askedAtMs + asked.options.timeout,
    }))
    .with({ kind: 'no-passkey' }, () => ({
      kind: 'closed' as const,
      reason:
        'nixie holds no passkey any more. Sign out, then enrol this browser with a code from nixie enrol-code.',
    }))
    .with({ kind: 'invalid' }, (invalid) => ({
      kind: 'closed' as const,
      reason: describeUnfinished(invalid),
    }))
    .exhaustive();
}

type Refused = Extract<ContractOutputs['session']['unlock'], { kind: 'refused' }>['why'];

function describeRefusal(why: Refused): string {
  return match(why)
    .with('newer-lock', () => 'This browser locked again meanwhile. Try again.')
    .with(P.union('lapsed', 'unknown-challenge'), () => 'That took too long. Try again.')
    .with(
      P.union('malformed', 'other-purpose', 'no-proof'),
      () => 'The passkey did not pass the check, so this browser stays locked. Try again.',
    )
    .exhaustive();
}
