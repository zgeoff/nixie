import type { ReadTx } from '@heynixie/kernel';
import { readKey } from '../state/read-key.ts';
import { readRunningCall } from '../state/read-running-call.ts';
import type { CallsScope } from '../types.ts';
import type { CallRefusal } from './call-refusals.ts';

type StartRefusal = Extract<CallRefusal, { readonly kind: 'not-connected' | 'call-running' }>;

// The first reason that no call can start now, or null.
export async function readStartRefusal(tx: ReadTx<CallsScope>): Promise<StartRefusal | null> {
  const key = await readKey(tx);

  if (key === null) {
    return { kind: 'not-connected' };
  }

  const running = await readRunningCall(tx);

  return running === null ? null : { kind: 'call-running' };
}
