import { expect, test } from 'bun:test';
import { readRecords } from '@heynixie/log/records';
import { removeTestRecordKey } from '@heynixie/log/test-utils';
import type { StartedClaim } from '@heynixie/tasks/task';
import { deliverTriggerBatch } from '@heynixie/triggers/source';
import invariant from 'tiny-invariant';
import { readBinding } from '../session/read-binding';
import { collectTaskInputs } from '../source/collect-task-inputs';
import { startTestCoding } from '../test-utils/start-test-coding';
import type { SessionEvent } from '../types';

async function setupTest() {
  const ctx = await startTestCoding();

  return {
    ...ctx,
    deliver: async (taskID: string, events: readonly SessionEvent[]) => {
      const binding = await readBinding(ctx.log.writer.db, taskID);

      invariant(binding);

      await deliverTriggerBatch(ctx.core, 'coding:atc', {
        cursor: events.at(-1)?.eventKey ?? '',
        events: collectTaskInputs(events, new Map([[binding.sessionID, binding]])),
      });
    },
    forgetLatest: async (taskID: string) => {
      const [entry] = await readRecords(ctx.log, {
        thread: taskID,
        kinds: ['trigger.task_input'],
        afterSequence: 0,
        order: 'newest',
        limit: 1,
      });

      invariant(entry);

      await removeTestRecordKey(ctx.log, entry.record.sequence);
    },
    joinSession: async (claim: StartedClaim) => {
      const listed = await ctx.callTool(claim, 'coding.list_sessions', {});

      const session = /"id":"(?<id>[^"]+)"/u.exec(JSON.stringify(listed.outcome))?.groups?.['id'];

      const taskID = await ctx.startTask(claim, {
        name: 'Your billing refactor',
        brief: 'Watch for a question.',
        session,
      });

      await ctx.runActions();
      await ctx.runSteps();

      return taskID;
    },
  };
}

test('it reads the state, the question and the last reply cut to its end, with no prompt or tail unless asked', async () => {
  const ctx = await setupTest();
  const claim = await ctx.claimConversation();

  ctx.adapter.addSession({
    id: 'cloud.3f9a1c2e.7c1d0e55',
    name: 'billing refactor',
    state: 'waiting',
    question: 'Which branch should I rebase on?',
    lastReply: `${'a'.repeat(500)}${'b'.repeat(2000)}`,
    prompt: 'Refactor the billing module.',
    turns: [{ user: 'Refactor the billing module.', assistant: 'Done.', tools: ['Edit'] }],
  });

  const taskID = await ctx.joinSession(claim);
  const read = await ctx.callTool(claim, 'coding.read', { task: taskID });

  expect(read.outcome).toStrictEqual({
    status: 'ok',
    result: {
      state: 'waiting',
      question: 'Which branch should I rebase on?',
      lastReply: { text: 'b'.repeat(2000), cut: true },
    },
  });
});

test('it reads the prompt and the last turns when asked', async () => {
  const ctx = await setupTest();
  const claim = await ctx.claimConversation();

  ctx.adapter.addSession({
    id: 'cloud.3f9a1c2e.7c1d0e55',
    name: 'billing refactor',
    state: 'idle',
    lastReply: 'The refactor is done.',
    prompt: 'Refactor the billing module.',
    turns: [
      { user: 'Refactor the billing module.', assistant: 'Started.', tools: ['Read'] },
      { user: 'Use the new invoice type.', assistant: 'Switched.', tools: ['Edit'] },
      { user: 'Run the tests.', assistant: 'The refactor is done.', tools: ['Bash'] },
    ],
  });

  const taskID = await ctx.joinSession(claim);
  const read = await ctx.callTool(claim, 'coding.read', { task: taskID, prompt: true, tail: 2 });

  expect(read.outcome).toStrictEqual({
    status: 'ok',
    result: {
      state: 'idle',
      question: null,
      lastReply: { text: 'The refactor is done.', cut: false },
      prompt: { text: 'Refactor the billing module.', cut: false },
      tail: {
        turns: [
          { user: 'Use the new invoice type.', assistant: 'Switched.', tools: ['Edit'] },
          { user: 'Run the tests.', assistant: 'The refactor is done.', tools: ['Bash'] },
        ],
        cut: false,
      },
    },
  });
});

test('it reads the tail as unsupported for a system that keeps no transcript', async () => {
  const ctx = await setupTest();
  const claim = await ctx.claimConversation();

  ctx.adapter.addSession({
    id: 'cloud.3f9a1c2e.7c1d0e55',
    name: 'billing refactor',
    state: 'running',
    turns: 'unsupported',
  });

  const taskID = await ctx.joinSession(claim);
  const read = await ctx.callTool(claim, 'coding.read', { task: taskID, tail: 1 });

  expect(read.outcome).toStrictEqual({
    status: 'ok',
    result: { state: 'running', question: null, lastReply: null, tail: { unsupported: true } },
  });
});

test('it refuses a task that is no coding task', async () => {
  const ctx = await setupTest();
  const claim = await ctx.claimConversation();
  const read = await ctx.callTool(claim, 'coding.read', { task: 'conversation' });

  expect(read.outcome).toStrictEqual({
    status: 'error',
    message: 'The task conversation is no coding task.',
  });
});

test('it shows starting before the queued spawn runs', async () => {
  const ctx = await setupTest();
  const claim = await ctx.claimConversation();

  const taskID = await ctx.startTask(claim, {
    name: 'Fix the flaky login test',
    brief: 'Find why the login test fails.',
    repo: { url: 'https://github.com/example/shop.git', ref: 'main' },
  });

  const read = await ctx.callTool(claim, 'coding.read', { task: taskID });

  expect(read.outcome).toStrictEqual({
    status: 'ok',
    result: { state: 'starting' },
  });
});

test('it refuses a coding task that is done', async () => {
  const ctx = await setupTest();
  const claim = await ctx.claimConversation();

  ctx.adapter.replyNext('start', { status: 'refused', canClear: false, reason: 'bad_args' });

  const taskID = await ctx.startTask(claim, {
    name: 'Fix the flaky login test',
    brief: 'Find why the login test fails.',
    repo: { url: 'https://github.com/example/shop.git', ref: 'main' },
  });

  await ctx.runActions();
  await ctx.runSteps();

  const read = await ctx.callTool(claim, 'coding.read', { task: taskID });

  expect(read.outcome).toStrictEqual({
    status: 'error',
    message: `The task ${taskID} is done.`,
  });
});

test('it gives an error outcome with the reason when the system refuses the read', async () => {
  const ctx = await setupTest();
  const claim = await ctx.claimConversation();

  ctx.adapter.addSession({
    id: 'cloud.3f9a1c2e.7c1d0e55',
    name: 'billing refactor',
    state: 'idle',
  });

  const taskID = await ctx.joinSession(claim);

  ctx.adapter.replyNext('read', { status: 'unknown', reason: 'timeout' });

  const read = await ctx.callTool(claim, 'coding.read', { task: taskID });

  expect(read.outcome).toStrictEqual({
    status: 'error',
    message: 'nixie could not read the session: timeout.',
  });
});

test('it gives a result that matches its own output schema, with a question, a long reply, a prompt and a tail', async () => {
  const ctx = await setupTest();
  const claim = await ctx.claimConversation();

  ctx.adapter.addSession({
    id: 'cloud.3f9a1c2e.7c1d0e55',
    name: 'billing refactor',
    state: 'waiting',
    question: 'Which branch should I rebase on?',
    lastReply: 'c'.repeat(3000),
    prompt: 'Refactor the billing module.',
    turns: [{ user: 'Refactor the billing module.', assistant: 'Done.', tools: ['Edit'] }],
  });

  const taskID = await ctx.joinSession(claim);
  const read = await ctx.callTool(claim, 'coding.read', { task: taskID, prompt: true, tail: 1 });

  const output = ctx.tools.get('coding.read')?.output;

  invariant(output);
  invariant(read.outcome.status === 'ok');

  expect(output.safeParse(read.outcome.result).success).toBe(true);
});

test('it reads watched and quiet notes newest first after the session ends', async () => {
  const ctx = await setupTest();
  const claim = await ctx.claimConversation();

  const session = 'cloud.3f9a1c2e.7c1d0e55';
  const at = '2027-03-09T10:00:00.000Z';

  ctx.adapter.addSession({ id: session, name: 'ledger', state: 'idle' });

  const task = await ctx.joinSession(claim);

  await ctx.callTool(claim, 'coding.watch', { task, wake: ['decision'] });

  await ctx.deliver(task, [
    { session, at, eventKey: 'a', kind: 'note', label: 'progress', text: 'Ran the checks.' },
    { session, at, eventKey: 'b', kind: 'note', label: 'decision', text: 'Keep the receipt?' },
    { session, at, eventKey: 'c', kind: 'state', state: 'ended', question: null },
  ]);

  await ctx.runSteps();

  const read = await ctx.callTool(claim, 'coding.read', { task, notes: {} });

  expect(read.outcome).toStrictEqual({
    status: 'ok',
    result: {
      notes: [
        { at, label: 'decision', text: 'Keep the receipt?' },
        { at, label: 'progress', text: 'Ran the checks.' },
      ],
    },
  });
});

test('it skips forgotten notes and leaves the offline session alone', async () => {
  const ctx = await setupTest();
  const claim = await ctx.claimConversation();

  const session = 'cloud.3f9a1c2e.7c1d0e55';
  const at = '2027-03-10T09:00:00.000Z';

  ctx.adapter.addSession({ id: session, name: 'ledger', state: 'idle' });

  const task = await ctx.joinSession(claim);

  await ctx.deliver(task, [
    { session, at, eventKey: 'a', kind: 'note', label: 'progress', text: 'Built the import.' },
    { session, at, eventKey: 'b', kind: 'note', label: 'blocked', text: 'Missing files.' },
  ]);

  await ctx.forgetLatest(task);

  ctx.adapter.replyNext('read', { status: 'unknown', reason: 'timeout' });

  const read = await ctx.callTool(claim, 'coding.read', { task, notes: {} });

  expect(read.outcome).toStrictEqual({
    status: 'ok',
    result: { notes: [{ at, label: 'progress', text: 'Built the import.' }] },
  });
});

test('it continues a long note across pages without splitting a character or repeating newer notes', async () => {
  const ctx = await setupTest();
  const claim = await ctx.claimConversation();

  const session = 'cloud.3f9a1c2e.7c1d0e55';
  const at = '2027-03-10T09:00:00.000Z';
  const prefix = `${'a'.repeat(7999)}🦆`;
  const note = { session, at, kind: 'note', label: 'progress' } as const;

  ctx.adapter.addSession({ id: session, name: 'ledger', state: 'idle' });

  const task = await ctx.joinSession(claim);

  await ctx.deliver(task, [
    { ...note, eventKey: 'a', text: 'Opened.' },
    { ...note, eventKey: 'b', text: `${prefix}Finished.` },
  ]);

  const first = await ctx.callTool(claim, 'coding.read', { task, notes: {} });

  invariant(first.outcome.status === 'ok');

  const before = first.outcome.result['next'];

  await ctx.deliver(task, [{ ...note, eventKey: 'c', text: 'New.' }]);

  const next = await ctx.callTool(claim, 'coding.read', { task, notes: { before } });

  expect([first.outcome.result, next.outcome]).toStrictEqual([
    { notes: [{ at, label: 'progress', text: prefix, part: 1 }], next: expect.any(String) },
    {
      status: 'ok',
      result: {
        notes: [
          { at, label: 'progress', text: 'Finished.', part: 2 },
          { at, label: 'progress', text: 'Opened.' },
        ],
      },
    },
  ]);
});

test('it leaves the twenty-first note for the next page', async () => {
  const ctx = await setupTest();
  const claim = await ctx.claimConversation();

  const session = 'cloud.3f9a1c2e.7c1d0e55';
  const at = '2027-03-10T09:00:00.000Z';

  ctx.adapter.addSession({ id: session, name: 'ledger', state: 'idle' });

  const task = await ctx.joinSession(claim);

  const events = Array.from({ length: 21 }, (_, index) => ({
    session,
    at,
    eventKey: String(index),
    kind: 'note' as const,
    label: 'progress' as const,
    text: `Batch ${String(index)}`,
  }));

  await ctx.deliver(task, events);

  const first = await ctx.callTool(claim, 'coding.read', { task, notes: {} });

  invariant(first.outcome.status === 'ok');

  const before = first.outcome.result['next'];

  const next = await ctx.callTool(claim, 'coding.read', { task, notes: { before } });

  expect([first.outcome.result['notes'], next.outcome]).toStrictEqual([
    events
      .slice(1)
      .toReversed()
      .map((event) => ({ at, label: event.label, text: event.text })),
    { status: 'ok', result: { notes: [{ at, label: 'progress', text: 'Batch 0' }] } },
  ]);
});

test('it points past a page of state changes to the older notes', async () => {
  const ctx = await setupTest();
  const claim = await ctx.claimConversation();

  const session = 'cloud.3f9a1c2e.7c1d0e55';
  const at = '2027-03-10T09:00:00.000Z';

  ctx.adapter.addSession({ id: session, name: 'ledger', state: 'idle' });

  const task = await ctx.joinSession(claim);

  await ctx.deliver(task, [
    { session, at, eventKey: 'a', kind: 'note', label: 'progress', text: 'Checked the totals.' },
    ...Array.from({ length: 100 }, (_, index) => ({
      session,
      at,
      eventKey: String(index),
      kind: 'state' as const,
      state: 'running' as const,
      question: null,
    })),
  ]);

  const first = await ctx.callTool(claim, 'coding.read', { task, notes: {} });

  invariant(first.outcome.status === 'ok');

  const before = first.outcome.result['next'];

  const next = await ctx.callTool(claim, 'coding.read', { task, notes: { before } });

  expect([first.outcome.result, next.outcome]).toStrictEqual([
    { notes: [], next: expect.any(String) },
    { status: 'ok', result: { notes: [{ at, label: 'progress', text: 'Checked the totals.' }] } },
  ]);
});

test('it refuses notes from a task that has no coding session', async () => {
  const ctx = await setupTest();
  const claim = await ctx.claimConversation();
  const read = await ctx.callTool(claim, 'coding.read', { task: 'conversation', notes: {} });

  expect(read.outcome).toStrictEqual({
    status: 'error',
    message: 'The task conversation is no coding task.',
  });
});

test('it asks for the returned cursor when before is malformed', async () => {
  const ctx = await setupTest();
  const claim = await ctx.claimConversation();

  const read = await ctx.callTool(claim, 'coding.read', {
    task: 't6m2k9p4xa',
    notes: { before: 'not a cursor' },
  });

  expect(read.outcome).toMatchObject({
    status: 'error',
    message: expect.stringContaining('Pass next'),
  });
});

test.each([{ prompt: true }, { tail: 1 }])(
  'it refuses a local notes request mixed with %j',
  async (extra) => {
    const ctx = await setupTest();
    const claim = await ctx.claimConversation();

    const read = await ctx.callTool(claim, 'coding.read', {
      task: 't6m2k9p4xa',
      notes: {},
      ...extra,
    });

    expect(read.outcome).toMatchObject({
      status: 'error',
      message: expect.stringContaining('notes'),
    });
  },
);
