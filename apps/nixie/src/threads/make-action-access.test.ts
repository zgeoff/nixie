import { expect, onTestFinished, test } from 'bun:test';
import type { ActionID, SubjectRef } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { z } from 'zod';
import { makeActionAccess } from './make-action-access.ts';

async function setupTest(isRecordOpen = false) {
  const inboxes = new Map([
    ['conversation', { kind: 'chat', isBlind: false } as const],
    ['inbox-check', { kind: 'check', isBlind: false } as const],
    ['inbox-review', { kind: 'check', isBlind: true } as const],
  ]);

  // Which thread holds each message.
  const messages = new Map([
    ['chat-post', 'conversation'],
    ['task-post', 'tasks/ferries'],
    ['elsewhere', 'tasks/unknown'],
  ]);

  const canReadAction = makeActionAccess({
    hostID: 'host',
    isInboxID: (threadID) => inboxes.has(threadID),
    readInbox: (_wired, inboxID) => Promise.resolve(inboxes.get(inboxID) ?? null),
    canReadRecord: () => Promise.resolve(isRecordOpen),
    probeMessage: (_wired, threadID, messageID) =>
      Promise.resolve(messages.get(messageID) === threadID),
  });

  const host = await startTestHost({ features: [], actors: [{ id: 'owner', label: 'you' }] });

  onTestFinished(async () => {
    await host.host.stop({ graceMs: 0 });
  });

  const actionID = z.custom<ActionID>().parse('act_1');

  return {
    // Whether a caller that reads for this thread may read an action that names these threads and
    // messages.
    probe: (
      reader: string | null,
      threads: readonly string[] = [],
      sent: readonly string[] = [],
      actorID = 'assistant',
    ) => {
      const cause: readonly SubjectRef[] =
        reader === null ? [] : [{ type: 'threads.thread', id: reader }];

      const action = {
        actionID,
        actorID: 'assistant',
        cause: threads.map((id) => ({ type: 'threads.thread', id })),
        reads: [],
        sources: sent.map((id) => ({ type: 'threads.message', id })),
      };

      return host.host.readPorts((wired) => canReadAction(wired, { actorID, cause }, action));
    },
  };
}

test('it lets the host CLI read any action', async () => {
  const ctx = await setupTest();
  const isReadable = await ctx.probe(null, ['inbox-review'], [], 'host');

  expect(isReadable).toBeTrue();
});

test('it lets a caller that no thread asks for read nothing', async () => {
  const ctx = await setupTest();
  const isReadable = await ctx.probe(null);

  expect(isReadable).toBeFalse();
});

test.each([
  ['a task', 'tasks/ferries'],
  ['a check', 'inbox-check'],
  ['a blind review', 'inbox-review'],
])('it lets %s read what its own thread did', async (_reader, threadID) => {
  const ctx = await setupTest();
  const isReadable = await ctx.probe(threadID, [threadID]);

  expect(isReadable).toBeTrue();
});

test.each([
  ['a task', 'tasks/ferries'],
  ['a check', 'inbox-check'],
  ['a blind review', 'inbox-review'],
])('it keeps a message of the main chat from %s', async (_reader, threadID) => {
  const ctx = await setupTest();
  const isReadable = await ctx.probe(threadID, [], ['chat-post']);

  expect(isReadable).toBeFalse();
});

test.each([
  ['the main chat', 'conversation'],
  ['a call', 'calls/booking'],
  ['a check', 'inbox-check'],
])('it lets %s read what a task did when its record is open to it', async (_reader, threadID) => {
  const ctx = await setupTest(true);
  const isReadable = await ctx.probe(threadID, ['tasks/ferries'], ['task-post']);

  expect(isReadable).toBeTrue();
});

test.each([
  ['the main chat', 'conversation'],
  ['a call', 'calls/booking'],
  ['a check', 'inbox-check'],
])('it keeps what a task did from %s when its record is closed', async (_reader, threadID) => {
  const ctx = await setupTest();
  const isReadable = await ctx.probe(threadID, ['tasks/ferries'], ['task-post']);

  expect(isReadable).toBeFalse();
});

test("it lets a chat read another inbox's action that its record is open to", async () => {
  const ctx = await setupTest(true);
  const isReadable = await ctx.probe('conversation', ['inbox-check']);

  expect(isReadable).toBeTrue();
});

test("it keeps another inbox's action from a chat that its record is closed to", async () => {
  const ctx = await setupTest();
  const isReadable = await ctx.probe('conversation', ['inbox-check']);

  expect(isReadable).toBeFalse();
});

test('it keeps other inboxes from a blind review whatever their records allow', async () => {
  const ctx = await setupTest(true);
  const isReadable = await ctx.probe('inbox-review', ['inbox-check']);

  expect(isReadable).toBeFalse();
});

test("it keeps another inbox's action from a task whatever its record allows", async () => {
  const ctx = await setupTest(true);
  const isReadable = await ctx.probe('tasks/ferries', ['inbox-check']);

  expect(isReadable).toBeFalse();
});

test('it keeps an action that touched any thread the caller may not read', async () => {
  const ctx = await setupTest();
  const isReadable = await ctx.probe('tasks/ferries', ['tasks/tides'], ['chat-post']);

  expect(isReadable).toBeFalse();
});

test.each([
  ['the main chat', 'conversation'],
  ['a task', 'tasks/ferries'],
  ['a check', 'inbox-check'],
])('it lets %s read its own action whatever that touched', async (_reader, threadID) => {
  const ctx = await setupTest();
  const isReadable = await ctx.probe(threadID, ['inbox-review', threadID], ['elsewhere']);

  expect(isReadable).toBeTrue();
});

test('it keeps an action whose message it finds in no thread at hand', async () => {
  const ctx = await setupTest();
  const isReadable = await ctx.probe('conversation', [], ['elsewhere']);

  expect(isReadable).toBeFalse();
});

test.each([
  ['the main chat', 'conversation', true],
  ['a task', 'tasks/ferries', false],
  ['a check', 'inbox-check', false],
])(
  'it gives %s an action that no thread had a part in: %s',
  async (_reader, threadID, expected) => {
    const ctx = await setupTest();
    const isReadable = await ctx.probe(threadID);

    expect(isReadable).toBe(expected);
  },
);
