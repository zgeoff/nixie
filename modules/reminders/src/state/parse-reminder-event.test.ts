import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseReminderEvent } from './parse-reminder-event.ts';

test.each(['reminders.set', 'reminders.edited'] as const)(
  'it reads the words and the time of %s, and fills in what the schedule left out',
  (kind) => {
    const event = parseReminderEvent(kind, {
      name: 'Bins',
      note: 'Put the bins out',
      when: { schedule: { repeat: { frequency: 'daily', at: ['19:00'] } } },
    });

    expect(event).toStrictEqual({
      kind,
      payload: {
        name: 'Bins',
        note: 'Put the bins out',
        when: {
          schedule: {
            repeat: { frequency: 'daily', at: ['19:00'] },
            zone: 'owner',
            catchUp: 'once',
          },
        },
      },
    });
  },
);

test.each(['reminders.delivered', 'reminders.cancelled'] as const)(
  'it reads %s, which holds nothing',
  (kind) => {
    expect(parseReminderEvent(kind, { stale: true })).toStrictEqual({ kind });
  },
);

test.each([
  [{ name: ' ', note: 'Put the bins out', when: { at: 9 } }, 'name'],
  [{ name: 'Bins', when: { at: 9 } }, 'note'],
  [{ name: 'Bins', note: 'Put the bins out', when: { at: 0 } }, 'when.at'],
])('it refuses %o, and names the field', (payload, field) => {
  expect(() => parseReminderEvent('reminders.set', payload)).toThrowWithMessage(
    UnreadableEventError,
    `reminders.set has no usable ${field}`,
  );
});

test('it refuses a kind that is no reminders event', () => {
  expect(() => parseReminderEvent('reminders.repeated', {})).toThrow(
    'reminders.repeated is not a reminders event kind',
  );
});
