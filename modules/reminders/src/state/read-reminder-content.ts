import type { ReadTx } from '@heynixie/kernel';
import type { ReminderContent, ReminderRow, RemindersScope } from '../types.ts';
import { parseReminderContent } from './parse-reminder-content.ts';

// A reminder's words and time, or null when they can't be read.
export async function readReminderContent(
  tx: ReadTx<RemindersScope>,
  row: Pick<ReminderRow, 'content_event_id'>,
): Promise<ReminderContent | null> {
  const opened = await tx.readPayload(row.content_event_id);

  return parseReminderContent(opened);
}
