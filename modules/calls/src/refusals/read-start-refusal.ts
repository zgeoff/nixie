import type { ReadTx } from '@heynixie/kernel';
import { readRunningCall } from '../state/read-running-call.ts';
import { readSpeech } from '../state/read-speech.ts';
import type { CallParts, CallsScope } from '../types.ts';
import type { CallRefusal } from './call-refusals.ts';

type StartRefusal = Extract<CallRefusal, { readonly kind: 'not-connected' | 'call-running' }>;

// The first reason that no call can start now, or null.
export async function readStartRefusal(
  tx: ReadTx<CallsScope>,
  parts: Pick<CallParts, 'options' | 'settings'>,
): Promise<StartRefusal | null> {
  const account = await readSpeech(tx, parts);

  if (account === null) {
    return { kind: 'not-connected' };
  }

  const running = await readRunningCall(tx);

  return running === null ? null : { kind: 'call-running' };
}
