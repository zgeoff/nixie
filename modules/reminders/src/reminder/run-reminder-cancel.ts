import { withWriteTransaction } from '@heynixie/log/records';
import type { RemindersContext } from '../types';
import { pickReminderToCancel } from './pick-reminder-to-cancel';
import { readReminderByShortID } from './read-reminder-by-short-id';
import { writeReminderCancel } from './write-reminder-cancel';

export function runReminderCancel(
  context: Pick<RemindersContext, 'log' | 'definitions'>,
  shortID: string,
) {
  return withWriteTransaction(context.log.writer, async (tx) => {
    const found = await readReminderByShortID(tx, shortID);

    const target = pickReminderToCancel(found);

    if (target.kind !== 'active') {
      return target;
    }

    await writeReminderCancel(tx, context, target.reminder);

    return { kind: 'cancelled', shortID: target.reminder.shortID } as const;
  });
}
