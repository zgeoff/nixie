import { parseStored } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { COMPUTER_KINDS } from '../constants.ts';
import type { ComputerScope } from '../types.ts';
import { readControl } from './read-control.ts';

export interface StandingAsk {
  readonly reason: string;
  readonly askedAtMs: number;
  readonly lapsesAtMs: number;
}

const asked = z.object({ reason: z.string() });

// The ask to take over that stands now, or null.
export async function readAsk(tx: ReadTx<ComputerScope>): Promise<StandingAsk | null> {
  const control = await readControl(tx);

  const eventID = control?.ask_event_id ?? null;
  const askedAtMs = control?.asked_at_ms ?? null;
  const lapsesAtMs = control?.ask_lapses_at_ms ?? null;

  // The worker ends one that lapsed, a moment after it did.
  if (eventID === null || askedAtMs === null || lapsesAtMs === null || lapsesAtMs <= tx.nowMs) {
    return null;
  }

  const opened = await tx.readPayload(eventID);

  return opened.kind === 'present'
    ? {
        reason: parseStored(COMPUTER_KINDS.asked, asked, opened.payload).reason,
        askedAtMs,
        lapsesAtMs,
      }
    : null;
}
