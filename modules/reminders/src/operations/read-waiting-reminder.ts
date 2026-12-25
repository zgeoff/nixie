import type { ReadTx } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { readReminderContent } from '../state/read-reminder-content.ts';
import { readReminderRow } from '../state/read-reminder-row.ts';
import type { ReminderContent, ReminderRow, RemindersScope } from '../types.ts';
import { NOT_FOUND } from './reminder-refusal.ts';
import type { ReminderRefusal } from './reminder-refusal.ts';

export const WAITING_KINDS = ['not-found', 'delivered', 'cancelled'] as const;

export type Found<Value, Kind extends string> =
  | ({ readonly kind: 'found' } & Value)
  | { readonly kind: 'refused'; readonly refusal: ReminderRefusal<Kind> };

export type WaitingReminder = Found<
  { readonly row: ReminderRow; readonly content: ReminderContent },
  (typeof WAITING_KINDS)[number]
>;

// The reminder while it is still to come, or the refusal to hand back. One whose words can't be read
// is on no list, so it counts as not found.
export async function readWaitingReminder(
  tx: ReadTx<RemindersScope>,
  reminderID: string,
): Promise<WaitingReminder> {
  const row = await readReminderRow(tx, reminderID);

  const content = row === undefined ? null : await readReminderContent(tx, row);

  if (row === undefined || content === null) {
    return { kind: 'refused', refusal: NOT_FOUND };
  }

  return match(row.state)
    .returnType<WaitingReminder>()
    .with('scheduled', () => ({ kind: 'found', row, content }))
    .with('delivered', (kind) => ({
      kind: 'refused',
      refusal: { kind, sentence: "That one-time reminder already came, so it can't change." },
    }))
    .with('cancelled', (kind) => ({
      kind: 'refused',
      refusal: { kind, sentence: "That reminder was cancelled, so it can't change." },
    }))
    .exhaustive();
}
