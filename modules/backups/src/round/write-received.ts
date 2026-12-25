import type { WriteTx } from '@heynixie/kernel';
import { BACKUP_SET_SUBJECT_TYPE } from '../constants.ts';
import { readRecordedSets } from '../state/read-recorded-sets.ts';
import type { BackupsScope } from '../types.ts';
import { pickReceived } from './pick-received.ts';
import type { Received } from './pick-received.ts';

export interface AnsweredSet {
  readonly set: number;
  readonly receipt: string;
}

// Records what the job answered for a set, or nothing when the set no longer waits. The worker and
// an ask for a backup can read one receipt at the same time, and only the first records it.
export async function writeReceived(
  tx: WriteTx<BackupsScope>,
  answered: AnsweredSet,
): Promise<Received | null> {
  const waiting = await readRecordedSets(tx, []);

  const recorded = waiting.find((set) => set.set === answered.set);

  if (recorded === undefined) {
    return null;
  }

  const received = pickReceived(answered.receipt, answered.set);

  await tx.append({
    kind: 'backups.received',
    subject: { type: BACKUP_SET_SUBJECT_TYPE, id: recorded.setID },
    copies: [],
    payload: { set: answered.set, ...received },
  });

  return received;
}
