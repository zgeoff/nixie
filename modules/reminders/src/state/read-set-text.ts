import type { ReadTx } from '@heynixie/kernel';
import type { RemindersScope } from '../types.ts';
import { parseSetText } from './parse-set-text.ts';
import type { SetText } from './parse-set-text.ts';

// Opens one sealed reminders.set event and reads its words. They live only in the event, so each
// read opens it; callers page on indexed columns first.
export async function readSetText(tx: ReadTx<RemindersScope>, eventID: string): Promise<SetText> {
  const opened = await tx.readPayload(eventID);

  return parseSetText(opened);
}
