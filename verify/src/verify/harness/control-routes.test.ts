import { expect, test } from 'bun:test';
import { controlRoutes } from './control-routes.ts';

test('#addReply rejects a reminder due past the dates that JavaScript holds', () => {
  const reply = {
    text: 'The reminder is set.',
    reminder: { name: 'Bees', note: 'Check the bees', inMinutes: 1_000_000_000_000 },
  };

  expect(controlRoutes.addReply.input.safeParse(reply).success).toBe(false);
});

test.each([
  { name: 'no time', time: {} },
  { name: 'both a time and a schedule', time: { inMinutes: 5, schedule: { repeat: {} } } },
])('#addReply rejects a reminder with $name', (row) => {
  const reply = {
    text: 'The reminder is set.',
    reminder: { name: 'Bees', note: 'Check the bees', ...row.time },
  };

  expect(controlRoutes.addReply.input.safeParse(reply).success).toBe(false);
});

test.each([
  { name: 'neither text nor silent', reply: {}, path: 'text' },
  { name: 'both text and silent', reply: { text: 'Nine.', silent: true }, path: 'text' },
  {
    name: 'a silent end that is held open',
    reply: { silent: true, holdSeconds: 5 },
    path: 'holdSeconds',
  },
  {
    name: 'a thread and the conversation',
    reply: { text: 'Nine.', inThread: 'Count the herons.', inConversation: true },
    path: 'as',
  },
  {
    name: 'a task and a thread',
    reply: { text: 'Nine.', as: 'Bird log', inThread: 'Count the herons.' },
    path: 'as',
  },
])('#addReply rejects a reply with $name', (row) => {
  const parsed = controlRoutes.addReply.input.safeParse(row.reply);

  expect(parsed.error?.issues.map((issue) => issue.path)).toStrictEqual([[row.path]]);
});

test.each([
  { name: 'words alone', reply: { text: 'Nine.' } },
  { name: 'a silent end in a thread', reply: { silent: true, inThread: 'Count the herons.' } },
  { name: 'words for a task', reply: { text: 'Nine.', as: 'Bird log', inConversation: false } },
])('#addReply takes a reply with $name', (row) => {
  expect(controlRoutes.addReply.input.safeParse(row.reply).data).toStrictEqual(row.reply);
});
