import type { WriteTx } from '@heynixie/kernel';
import type { FeatureTimers, SavedTiming } from '@heynixie/timers';
import { REMINDER_SUBJECT_TYPE } from '../constants.ts';
import { toStoredContent } from '../operations/to-stored-content.ts';
import type { ReminderDestination, RemindersScope } from '../types.ts';

interface ImportedReminder {
  readonly name: string;
  readonly note: string;
  readonly destination: ReminderDestination;
  readonly previousKey: string;
  readonly timing: SavedTiming;
}

export async function writeImportedReminder(
  tx: WriteTx<RemindersScope>,
  timers: Pick<FeatureTimers, 'importTiming'>,
  input: ImportedReminder,
): Promise<void> {
  const subject = tx.newSubject(REMINDER_SUBJECT_TYPE);
  const timing = input.timing;
  const when = timing.kind === 'at' ? { at: timing.at } : { schedule: timing.schedule };

  await tx.append({
    kind: 'reminders.set',
    subject,
    payload: { ...toStoredContent({ ...input, when }), destination: { ...input.destination } },
  });

  await timers.importTiming(tx.wired, {
    key: subject.id,
    previousKey: input.previousKey,
    timing,
    payload: {},
    subjects: [subject],
  });
}
