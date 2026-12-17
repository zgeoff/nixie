import type { JsonObject } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import type { Parsed, ReminderEvent } from '../types.ts';

// Checks one event's kind and payload against the public event shapes. The projection applies only
// what passes, and an importer can check what it builds before appending it.
export function parseReminderEvent(kind: string, payload: JsonObject): Parsed<ReminderEvent> {
  const occurrenceID = payload['occurrenceID'];

  if (typeof occurrenceID !== 'string' || occurrenceID === '') {
    return invalid(kind, 'occurrenceID');
  }

  return match(kind)
    .returnType<Parsed<ReminderEvent>>()
    .with('reminders.set', (named) => {
      const reminderID = payload['reminderID'];
      const ownerID = payload['ownerID'];
      const text = payload['text'];
      const dueAtMs = payload['dueAtMs'];

      if (!isID(reminderID)) {
        return invalid(kind, 'reminderID');
      }

      if (!isID(ownerID)) {
        return invalid(kind, 'ownerID');
      }

      if (typeof text !== 'string' || text.trim() === '') {
        return invalid(kind, 'text');
      }

      if (!isWholeMs(dueAtMs)) {
        return invalid(kind, 'dueAtMs');
      }

      return {
        kind: 'valid',
        input: { kind: named, payload: { reminderID, occurrenceID, ownerID, text, dueAtMs } },
      };
    })
    .with('reminders.rescheduled', (named) => {
      const dueAtMs = payload['dueAtMs'];

      if (!isWholeMs(dueAtMs)) {
        return invalid(kind, 'dueAtMs');
      }

      return { kind: 'valid', input: { kind: named, payload: { occurrenceID, dueAtMs } } };
    })
    .with('reminders.waiting', 'reminders.delivery-failed', (named) => {
      const reason = payload['reason'];
      const attempt = payload['attempt'];

      if (typeof reason !== 'string') {
        return invalid(kind, 'reason');
      }

      if (!isAttempt(attempt)) {
        return invalid(kind, 'attempt');
      }

      return { kind: 'valid', input: { kind: named, payload: { occurrenceID, reason, attempt } } };
    })
    .with('reminders.delivered', (named) => {
      const receipt = payload['receipt'];
      const attempt = payload['attempt'];

      if (receipt !== null && typeof receipt !== 'string') {
        return invalid(kind, 'receipt');
      }

      if (!isAttempt(attempt)) {
        return invalid(kind, 'attempt');
      }

      return { kind: 'valid', input: { kind: named, payload: { occurrenceID, receipt, attempt } } };
    })
    .with('reminders.cancelled', (named) => ({
      kind: 'valid',
      input: { kind: named, payload: { occurrenceID } },
    }))
    .otherwise(() => ({ kind: 'invalid', issue: `${kind} is not a reminders event kind` }));
}

function invalid(kind: string, field: string): { kind: 'invalid'; issue: string } {
  return { kind: 'invalid', issue: `${kind} needs a valid ${field}` };
}

function isID(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

function isWholeMs(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function isAttempt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;
}
