import type { ReadTx } from '@heynixie/kernel';
import type { TasksScope } from '../types.ts';
import { findEventText } from './find-event-text.ts';

// The named text field of one sealed event, or null once erased or damaged.
export async function readEventText(
  tx: ReadTx<TasksScope>,
  eventID: string,
  field: string,
): Promise<string | null> {
  const opened = await tx.readPayload(eventID);

  return findEventText(opened, field);
}
