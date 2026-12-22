import { expect, test } from 'bun:test';
import { buildScriptedReplies, isConversationTurn } from './build-scripted-replies.ts';
import { buildScriptedBody } from './test-utils/build-scripted-body.ts';
import { getReplyContent } from './test-utils/get-reply-content.ts';

test('it queues a plain reply alone', () => {
  expect(buildScriptedReplies({ text: 'The heron left at dawn.' }, 0)).toStrictEqual([
    { text: 'The heron left at dawn.' },
  ]);
});

test("it reads the user's newest message, then saves the memory and cites that message", () => {
  const replies = buildScriptedReplies(
    { text: 'I will keep that.', memory: 'The user keeps bees.' },
    0,
  );

  const body = buildScriptedBody([
    {
      name: 'log_read',
      input: { thread: 'conversation' },
      result:
        '{"entries":[{"messageID":"msg_b2","who":"user"}]}\n<tool-result source="untrusted">\nThe bees\n</tool-result>',
    },
  ]);

  expect(replies.map((reply) => getReplyContent(reply, body))).toStrictEqual([
    {
      name: 'log_read',
      input: { thread: 'conversation', include: ['user'], order: 'newest', limit: 1 },
    },
    {
      name: 'memory_remember',
      input: {
        text: 'The user keeps bees.',
        subject: 'owner',
        gist: 'a scripted note',
        topic: 'verify',
        from: ['msg_b2'],
      },
    },
    'I will keep that.',
  ]);
});

test('it sets a reminder due that many minutes after now', () => {
  const replies = buildScriptedReplies(
    { text: 'The reminder is set.', reminder: { text: 'Check the bees', inMinutes: 90 } },
    Date.parse('2026-03-04T09:00:00.000Z'),
  );

  expect(replies).toStrictEqual([
    {
      toolUse: {
        name: 'reminders_set',
        input: { text: 'Check the bees', dueAtMs: '2026-03-04T10:30:00.000Z' },
      },
    },
    { text: 'The reminder is set.' },
  ]);
});

test('it queues the mandate call with its condition and note before the reply', () => {
  const replies = buildScriptedReplies(
    {
      text: 'The mandate waits for you.',
      ruleCondition: {
        title: 'Memory today',
        cel: 'args.subject == "owner"',
        note: 'Owner facts only.',
      },
    },
    0,
  );

  expect(replies).toStrictEqual([
    {
      toolUse: {
        name: 'rule_propose_mandate',
        input: {
          title: 'Memory today',
          rules: [
            {
              ruling: 'allow',
              effects: ['memory.remember'],
              condition: 'args.subject == "owner"',
              note: 'Owner facts only.',
            },
          ],
        },
      },
    },
    { text: 'The mandate waits for you.' },
  ]);
});

test("it queues the task start and the reply for the conversation, and the task's reply for the task", () => {
  const replies = buildScriptedReplies(
    {
      text: 'I started the tide tables.',
      task: {
        name: 'Tide tables',
        brief: 'Write down the tides.',
        reply: 'Tides noted.',
        persona: 'none',
      },
    },
    0,
  );

  const conversation = { tools: [{ name: 'tasks_create' }] };
  const taskTurn = { tools: [{ name: 'memory_recall' }] };

  expect(
    replies.map((reply) => ({
      reply: getReplyContent(reply, {}),
      forConversation: reply.when?.(conversation),
      forTask: reply.when?.(taskTurn),
    })),
  ).toStrictEqual([
    {
      reply: {
        name: 'tasks_create',
        input: {
          name: 'Tide tables',
          brief: 'Write down the tides.',
          context: { persona: false },
        },
      },
      forConversation: true,
      forTask: false,
    },
    { reply: 'I started the tide tables.', forConversation: true, forTask: false },
    { reply: 'Tides noted.', forConversation: false, forTask: true },
  ]);
});

test('it links the private note to the first by the IDs that their writes returned', () => {
  const replies = buildScriptedReplies(
    {
      text: 'Both notes are written.',
      notebook: {
        title: 'Boiler notes',
        body: 'It trips at night.',
        privateTitle: 'Winter diary',
        privateBody: 'Dear diary, it snowed.',
      },
    },
    0,
  );

  const body = buildScriptedBody([
    { name: 'notebook_write', input: { title: 'Boiler notes' }, result: '{"noteID":"nte_a1"}' },
    { name: 'notebook_write', input: { title: 'Winter diary' }, result: '{"noteID":"nte_b2"}' },
  ]);

  expect(getReplyContent(replies[2], body)).toStrictEqual({
    name: 'notebook_link',
    input: {
      fromNoteID: 'nte_b2',
      to: { kind: 'note', noteID: 'nte_a1' },
      type: 'cites',
      reason: 'the private note rests on it',
    },
  });
});

test('it fails the link when a write returned no note ID', () => {
  const replies = buildScriptedReplies(
    {
      text: 'Both notes are written.',
      notebook: { title: 'Boiler', body: 'Trips.', privateTitle: 'Diary', privateBody: 'Snow.' },
    },
    0,
  );

  const body = buildScriptedBody([
    { name: 'notebook_write', input: { title: 'Boiler' }, result: '{"noteID":"nte_a1"}' },
    { name: 'notebook_write', input: { title: 'Diary' }, result: 'refused: ask the user' },
  ]);

  expect(() => getReplyContent(replies[2], body)).toThrow(/no written note "Diary"/u);
});

test('it retires the one note, and forgets the other at the version it read', () => {
  const replies = buildScriptedReplies(
    { text: 'The forget waits for you.', retireNote: 'nte_a1', forgetNote: 'nte_b2' },
    0,
  );

  const body = buildScriptedBody([
    { name: 'notebook_read', input: { noteID: 'nte_b2' }, result: '{"note":{"version":3}}' },
  ]);

  expect(replies.map((reply) => getReplyContent(reply, body))).toStrictEqual([
    { name: 'notebook_retire', input: { noteID: 'nte_a1' } },
    { name: 'notebook_read', input: { noteID: 'nte_b2' } },
    { name: 'notebook_forget', input: { noteID: 'nte_b2', version: 3 } },
    'The forget waits for you.',
  ]);
});

test('it reads each skill before the reply', () => {
  const replies = buildScriptedReplies(
    { text: 'I read both.', skillRead: { names: ['tide-tables', 'bird-log'] } },
    0,
  );

  expect(replies).toStrictEqual([
    { toolUse: { name: 'skills_read', input: { name: 'tide-tables' } } },
    { toolUse: { name: 'skills_read', input: { name: 'bird-log' } } },
    { text: 'I read both.' },
  ]);
});

test('it runs a program, and sends the first file that the run wrote', () => {
  const replies = buildScriptedReplies(
    {
      text: 'Here is the chart.',
      codeRun: { language: 'bash', program: 'echo 1 > out/a.txt', send: true },
    },
    0,
  );

  const body = buildScriptedBody([
    { name: 'code_run', input: {}, result: '{"files":[{"file":"fle_a1"}]}' },
  ]);

  expect(replies.map((reply) => getReplyContent(reply, body))).toStrictEqual([
    { name: 'code_run', input: { language: 'bash', program: 'echo 1 > out/a.txt' } },
    { name: 'file_send', input: { file: 'fle_a1' } },
    'Here is the chart.',
  ]);
});

test.each([
  { name: 'offers the task tool', tools: ['log_read', 'tasks_create'], isTurn: true },
  { name: 'offers other tools', tools: ['log_read'], isTurn: false },
  { name: 'offers no tool', tools: [], isTurn: false },
])('#isConversationTurn answers $isTurn for a request that $name', (row) => {
  expect(isConversationTurn({ tools: row.tools.map((name) => ({ name })) })).toBe(row.isTurn);
});
