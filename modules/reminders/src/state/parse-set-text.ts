import type { PayloadOpened } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { parseReminderEvent } from './parse-reminder-event.ts';

export type SetText =
  | { readonly kind: 'present'; readonly text: string }
  | { readonly kind: 'erased' }
  | { readonly kind: 'damaged'; readonly detail: string };

// Reads a reminder's words from its opened reminders.set event.
export function parseSetText(opened: PayloadOpened): SetText {
  if (opened.kind !== 'present') {
    return opened;
  }

  const event = parseReminderEvent('reminders.set', opened.payload);

  invariant(event.kind === 'reminders.set', 'the parser gives back the kind it was given');

  return { kind: 'present', text: event.payload.text };
}
