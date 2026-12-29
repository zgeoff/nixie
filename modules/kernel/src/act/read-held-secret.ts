import type { EventEnvelope, EventLog } from '../core-tier/types.ts';
import type { KernelReadTx } from '../kernel-parts.ts';
import type { ActionID } from '../types.ts';
import { ACTION_SECRET_HELD } from './constants.ts';
import { readIntactEnvelopes } from './read-intact-envelopes.ts';

export async function readHeldSecret(
  log: EventLog,
  ktx: KernelReadTx,
  actionID: ActionID,
): Promise<EventEnvelope | undefined> {
  const eventIDs = await log.readPresent(ktx.tx, { type: 'kernel.action', id: actionID });
  const read = await readIntactEnvelopes(log, ktx.tx, eventIDs);

  return read.envelopes.findLast(
    (event) => event.kind === ACTION_SECRET_HELD && event.payload.kind === 'present',
  );
}
