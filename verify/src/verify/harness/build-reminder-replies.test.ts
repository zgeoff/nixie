import { expect, test } from 'bun:test';
import { buildReminderReplies } from './build-reminder-replies.ts';
import { getReplyContent } from './test-utils/get-reply-content.ts';

test('it sets a repeat on its schedule', () => {
  const schedule = { repeat: { frequency: 'weekly', byDay: ['tue'], at: ['19:00'] } };

  const replies = buildReminderReplies(
    { reminder: { name: 'Bees', note: 'Check the bees', schedule } },
    { nowMs: () => Date.parse('2026-03-04T09:00:00.000Z') },
  );

  expect(replies.map((reply) => getReplyContent(reply, {}))).toStrictEqual([
    {
      name: 'reminders_set',
      input: {
        name: 'Bees',
        note: 'Check the bees',
        threadID: 'conversation',
        when: { schedule },
      },
    },
  ]);
});

test('it changes only what an edit names, skips a time, and snoozes to minutes after the call', () => {
  const replies = buildReminderReplies(
    {
      editReminder: { reminderID: 'rem_a1', note: 'Feed the bees' },
      skipReminder: 'rem_a1',
      snoozeReminder: { reminderID: 'rem_a1', inMinutes: 90 },
    },
    { nowMs: () => Date.parse('2026-03-04T09:00:00.000Z') },
  );

  expect(replies.map((reply) => getReplyContent(reply, {}))).toStrictEqual([
    { name: 'reminders_edit', input: { reminderID: 'rem_a1', note: 'Feed the bees' } },
    { name: 'reminders_skip', input: { reminderID: 'rem_a1' } },
    {
      name: 'reminders_snooze',
      input: { reminderID: 'rem_a1', until: '2026-03-04T10:30:00.000Z' },
    },
  ]);
});
