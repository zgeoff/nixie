import type { EventEnvelope, EventLog } from '../core-tier/types.ts';
import type { KernelReadTx } from '../kernel-parts.ts';
import type { ActionID } from '../types.ts';
import { ACTION_SECRET_HELD } from './constants.ts';
import { readSubjectEvents } from './read-subject-events.ts';

export async function readHeldSecret(
  log: EventLog,
  ktx: KernelReadTx,
  actionID: ActionID,
): Promise<EventEnvelope | undefined> {
  const events = await readSubjectEvents(log, ktx.tx, { type: 'kernel.action', id: actionID });

  return events.findLast(
    (event) => event.kind === ACTION_SECRET_HELD && event.payload.kind === 'present',
  );
}
