import type { ReadTx } from '@heynixie/kernel';
import { readKey } from '../state/read-key.ts';
import { readRunningCall } from '../state/read-running-call.ts';
import type { CallParts, CallsScope } from '../types.ts';
import type { CallRefusal } from './call-refusals.ts';

type StartRefusal = Extract<
  CallRefusal,
  { readonly kind: 'not-connected' | 'no-price' | 'call-running' | 'no-room' }
>;

// The first reason that no call can start now, or null.
export async function readStartRefusal(
  tx: ReadTx<CallsScope>,
  parts: Pick<CallParts, 'options' | 'settings'>,
): Promise<StartRefusal | null> {
  const key = await readKey(tx);

  if (key === null) {
    return { kind: 'not-connected' };
  }

  const settings = await parts.settings.read(tx);

  if (settings.values.dollarsPerMinute === null) {
    return { kind: 'no-price' };
  }

  const running = await readRunningCall(tx);

  if (running !== null) {
    return { kind: 'call-running' };
  }

  const room = await parts.options.paid.readRoom(tx.wired, settings.values.dollarsPerMinute);

  if (room.kind === 'room') {
    return null;
  }

  const zone = await parts.options.readZone(tx.wired);

  return {
    ...room,

    // The locale that writes a date as 2026-11-04.
    today: new Date(tx.nowMs).toLocaleDateString('sv-SE', { timeZone: zone }),
  };
}
