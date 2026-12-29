import type { ReadTx } from '@heynixie/kernel';
import { DESKTOP_SUBJECT_TYPE } from '../constants.ts';
import { readAsk } from '../state/read-ask.ts';
import { readControl } from '../state/read-control.ts';
import type { ComputerScope } from '../types.ts';
import type { WaitingAsks } from './types.ts';

// The ask to take over that stands, which waits for the user until somebody takes over or it lapses.
export async function readWaitingAsks(tx: ReadTx<ComputerScope>): Promise<WaitingAsks> {
  const control = await readControl(tx);
  const ask = await readAsk(tx);

  return control === null || ask === null
    ? { items: [], nextAtMs: null }
    : {
        items: [
          {
            subject: { type: DESKTOP_SUBJECT_TYPE, id: control.desktop_id },
            sinceMs: ask.askedAtMs,
            level: 'alert',
            text: ask.reason,
          },
        ],
        nextAtMs: ask.lapsesAtMs,
      };
}
