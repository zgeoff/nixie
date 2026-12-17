import type { ReadTx } from '@heynixie/kernel';
import type { TasksScope } from '../types.ts';

// The named text field of one sealed event, or null once erased or damaged.
export async function readEventText(
  tx: ReadTx<TasksScope>,
  eventID: string,
  field: string,
): Promise<string | null> {
  const opened = await tx.readPayload(eventID);

  const text = opened.kind === 'present' ? opened.payload[field] : undefined;

  return typeof text === 'string' ? text : null;
}
