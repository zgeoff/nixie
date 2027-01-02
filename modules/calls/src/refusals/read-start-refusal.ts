import type { ReadTx } from '@heynixie/kernel';
import { readRunningCall } from '../state/read-running-call.ts';
import type { CallParts, CallsScope } from '../types.ts';
import type { CallRefusal } from './call-refusals.ts';

type StartRefusal = Extract<CallRefusal, { readonly kind: 'not-connected' | 'call-running' }>;

// The first reason that no call can start now, or null.
export async function readStartRefusal(
  tx: ReadTx<CallsScope>,
  parts: Pick<CallParts, 'options' | 'settings'>,
): Promise<StartRefusal | null> {
  const saved = await parts.settings.read(tx);
  const account = await parts.options.speech.resolve(tx.wired, saved.values);

  if (account === null) {
    return { kind: 'not-connected' };
  }

  if ('message' in account) {
    return { kind: 'not-connected', unavailable: account };
  }

  const running = await readRunningCall(tx);

  return running === null ? null : { kind: 'call-running' };
}
