import { expect, onTestFinished, test } from 'bun:test';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createFakeCodeRuntime, runFakeLines } from '@heynixie/code/test-utils';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { field } from '@heynixie/kernel';
import { createTestBrowser } from '@heynixie/notifications/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { signInDevice } from '../../start/test-utils/sign-in-device.ts';
import { startAssistantTestHost } from './start-assistant-test-host.ts';

function setupTest() {
  return startAssistantTestHost([], {
    isClockStill: true,
    isStoreInMemory: true,
    wakeAfterMs: 60_000,
  });
}

test('it wakes only the original Conversation and explains the clock only there', async () => {
  const ctx = await setupTest();

  ctx.scripted.push(
    { text: 'The trail opens tomorrow.' },
    { text: 'I have the map.' },
    { text: 'Nothing is due.' },
  );

  const opened = await ctx.nixie.you.act('conversation.create-thread', {
    message: 'Trail conditions',
  });

  invariant(opened.kind === 'done', 'the ordinary thread opened');

  const read = await ctx.nixie.you.act('conversation.read-thread', {
    threadID: field.id('conversation.thread').parse(opened.value.threadID),
  });

  invariant(read.kind === 'done', 'the ordinary thread was read');

  const [inbox] = read.value.thread.participants;

  invariant(inbox, 'the ordinary thread has a participant');

  const waitForTurns = (threadID: string, count: number) =>
    waitFor(async () => {
      const turns = await ctx.nixie.you.act('agent.turns', { threadID, sinceMs: 0 });

      invariant(turns.kind === 'done', 'the turns were read');

      expect(turns.value.map((turn) => turn.outcome)).toStrictEqual(
        Array.from({ length: count }, () => 'finished'),
      );
    });

  await waitForTurns(inbox.inboxID, 1);

  ctx.advanceClock(30_000);

  const sent = await ctx.nixie.you.act('conversation.post', { text: 'Bring the map.' });

  invariant(sent.kind === 'done', 'the Conversation message was posted');

  await waitForTurns(CONVERSATION_THREAD_ID, 1);

  ctx.advanceClock(60_000);

  await waitForTurns(CONVERSATION_THREAD_ID, 2);
  await waitForTurns(inbox.inboxID, 1);

  expect(
    ctx.scripted.requests.map((request) =>
      request.system.includes(
        'A heartbeat gives you a turn of your own. You can use it however you like, including ending it silently.',
      ),
    ),
  ).toStrictEqual([false, true, true]);

  expect(ctx.scripted.requests[2]?.messages.at(-1)).toStrictEqual({
    role: 'user',
    text: expect.stringMatching(
      /^<system-message type="heartbeat" [^>]+>\n1 minute has passed\.\n<\/system-message [^>]+>$/u,
    ),
  });

  const preview = await ctx.nixie.you.act('instructions.render', {
    agentID: field.id('agents.agent').parse(inbox.agentID),
    threadID: field.id('conversation.thread').parse(CONVERSATION_THREAD_ID),
  });

  invariant(preview.kind === 'done', 'the original conversation prompt is available');

  const [, originalRequest] = ctx.scripted.requests;

  invariant(originalRequest !== undefined, 'the conversation asked the model');

  expect(preview.value.system).toBe(originalRequest.system);
});

test('it starts ordinary chat with thread list, find and send and returns the signed pages to the model', async () => {
  const ctx = await setupTest();

  const models = await ctx.nixie.you.act('models.choose', {
    agentModels: {
      quick: {
        choice: { provider: 'shed', model: 'orchard-small' },
        about: 'Short questions',
      },
    },
  });

  invariant(models.kind === 'done', 'the model with tool search is available');

  ctx.scripted.push({ text: 'The bridge is open.' });

  const opening = 'Canal crossings';

  const opened = await ctx.nixie.you.act('conversation.create-thread', {
    message: opening,
    model: 'quick',
  });

  invariant(opened.kind === 'done', 'the ordinary thread opened');

  const threadID = opened.value.threadID;
  const messageID = opened.value.messageID;

  const latest = await waitFor(async () => {
    const read = await ctx.nixie.you.act('conversation.read-thread', {
      threadID: field.id('conversation.thread').parse(threadID),
    });

    invariant(read.kind === 'done', 'the ordinary thread was read');

    const reply = read.value.messages.at(-1);

    invariant(reply, 'the thread has a message');

    expect(reply.text).toBe('The bridge is open.');

    return reply.messageID;
  });

  expect(ctx.scripted.requests[0]?.tools.map((tool) => tool.name)).toIncludeAllMembers([
    'threads_list',
    'threads_find',
    'threads_send',
    'turn_end_silently',
  ]);

  expect(ctx.usedModels).toStrictEqual(['orchard-small']);

  ctx.scripted.push(
    {
      toolUses: [
        { name: 'threads_list', input: {} },
        { name: 'threads_find', input: { query: 'canal' } },
        { name: 'threads_read', input: { threadID, messageID } },
      ],
    },
    { text: 'I found the crossing notes.' },
  );

  const sent = await ctx.nixie.you.act('conversation.post', { text: 'Find my canal notes.' });

  invariant(sent.kind === 'done', 'the Conversation message was posted');

  const answered = await waitFor(() => {
    const request = ctx.scripted.requests.at(2);

    invariant(request, 'the provider received a follow-up request');

    return request;
  });

  const readResult = (tool: string): unknown => {
    const result = answered.messages.find((one) => one.role === 'result' && one.name === tool);

    invariant(result?.role === 'result', `the provider received a result for ${tool}`);

    expect(result.isError).toBe(false);

    return JSON.parse(result.text);
  };

  const summary = expect.objectContaining({ threadID, subject: opening, messageID: latest });

  expect(readResult('threads_list')).toStrictEqual({
    items: expect.arrayContaining([summary]),
    next: null,
  });

  expect(readResult('threads_find')).toStrictEqual({ items: [summary], next: null });

  expect(readResult('threads_read')).toStrictEqual({
    items: [expect.objectContaining({ text: opening, messageID, author: { kind: 'user' } })],
    next: null,
  });
});

test('it starts an installed host whose store sits in the test folder', async () => {
  const testHost = await startAssistantTestHost();

  expect([
    existsSync(join(testHost.folder, 'nixie.db')),
    testHost.nixie.actors.owner.label,
  ]).toStrictEqual([true, 'you']);
});

test('it lets the assistant end a heartbeat without a reply or notification', async () => {
  const testHost = await startAssistantTestHost(
    [{ text: 'Noted.' }, { toolUses: [{ name: 'turn_end_silently', input: {} }] }],
    {
      isClockStill: true,
      isStoreInMemory: true,
      wakeAfterMs: 60_000,
    },
  );

  const afterSeq = await testHost.nixie.host.readHeadSeq();

  const ended = new AbortController();

  await testHost.nixie.you.act('conversation.post', { text: 'Plant the garlic in March.' });

  for await (const event of testHost.nixie.you.follow(afterSeq, ended.signal)) {
    if (event.kind === 'agent.turn-ended') {
      ended.abort();
      break;
    }
  }

  expect(testHost.scripted.requests).toHaveLength(1);

  const session = await signInDevice(testHost.nixie, 'Kitchen tablet');

  const browser = createTestBrowser('https://push.example.test');

  const registered = await testHost.nixie
    .youOn(session.sessionID)
    .act('notifications.turn-on', browser.registration);

  invariant(registered.kind === 'done', 'the browser could not receive notifications');

  const before = await testHost.nixie.you.act('conversation.read', {});
  const afterReply = await testHost.nixie.host.readHeadSeq();

  const finished = new AbortController();

  const events: string[] = [];
  let throughSeq = Infinity;

  testHost.advanceClock(60_000);

  for await (const event of testHost.nixie.you.follow(afterReply, finished.signal)) {
    events.push(event.kind);

    if (event.kind === 'agent.turn-ended') {
      expect(event.clear['silent']).toBe(true);

      throughSeq = await testHost.nixie.host.readHeadSeq();
    }

    if (event.seq >= throughSeq) {
      finished.abort();
      break;
    }
  }

  const after = await testHost.nixie.you.act('conversation.read', {});

  invariant(before.kind === 'done' && after.kind === 'done', 'the conversation read failed');

  expect(after.value).toStrictEqual(before.value);
  expect(events.filter((kind) => kind.startsWith('notifications.'))).toStrictEqual([]);
  expect(testHost.scripted.requests).toHaveLength(2);

  expect(testHost.scripted.requests[1]?.messages.at(-1)).toStrictEqual({
    role: 'user',
    text: expect.stringMatching(
      /^<system-message type="heartbeat" [^>]+>\n1 minute has passed\.\n<\/system-message [^>]+>$/u,
    ),
  });
});

test('it moves the host clock on by the time the test advances it', async () => {
  const testHost = await startAssistantTestHost();
  const before = await testHost.nixie.you.act('time.now', {});

  testHost.advanceClock(86_400_000);

  const after = await testHost.nixie.you.act('time.now', {});

  invariant(before.kind === 'done' && after.kind === 'done', 'a time read did not finish');

  expect(after.value.nowMs - before.value.nowMs).toBeWithin(86_400_000, 86_460_000);
});

test('it starts the host clock at the time it is given, in the zone it is given', async () => {
  const testHost = await startAssistantTestHost([], {
    startAtMs: Date.parse('2027-05-08T07:00:00Z'),
    homeZone: 'Australia/Sydney',
  });

  const now = await testHost.nixie.you.act('time.now', {});

  invariant(now.kind === 'done', 'the time read did not finish');

  expect([now.value.nowMs, now.value.timeZone]).toStrictEqual([
    expect.toBeWithin(Date.parse('2027-05-08T07:00:00Z'), Date.parse('2027-05-08T07:01:00Z')),
    'Australia/Sydney',
  ]);
});

test('it keeps the host clock still between the moves of a test that asks for it', async () => {
  const testHost = await startAssistantTestHost([], {
    startAtMs: Date.parse('2027-05-08T07:00:00Z'),
    isClockStill: true,
  });

  const before = testHost.clock.now();

  testHost.advanceClock(60_000);

  expect([before, testHost.clock.now()]).toStrictEqual([
    Date.parse('2027-05-08T07:00:00Z'),
    Date.parse('2027-05-08T07:01:00Z'),
  ]);
});

test('it answers a message on a store in memory, and writes no file', async () => {
  const testHost = await startAssistantTestHost([{ text: 'Noted.' }], { isStoreInMemory: true });

  await testHost.nixie.you.act('conversation.post', { text: 'Sow the peas.' });

  await waitFor(() => {
    expect(testHost.scripted.requests).toHaveLength(1);
  });

  await waitFor(async () => {
    const read = await testHost.nixie.you.act('conversation.read', {});

    invariant(read.kind === 'done', 'the read did not finish');

    expect(
      read.value.map((message) => (message.state === 'present' ? message.text : null)),
    ).toStrictEqual(['Sow the peas.', 'Noted.']);
  });

  expect(readdirSync(testHost.folder)).toStrictEqual([]);
});

test('it stops a host on a store in memory with nothing left undone', async () => {
  const testHost = await startAssistantTestHost([], { isStoreInMemory: true });
  const report = await testHost.nixie.stop({ graceMs: 0 });

  expect(report).toStrictEqual({ abandoned: [], errors: [] });
});

test('it stops the host that replaced its own before the folder goes', async () => {
  const testHost = await startAssistantTestHost();

  await testHost.nixie.stop({ graceMs: 0 });

  const isFolderThere: boolean[] = [];
  const folder = testHost.folder;

  testHost.replaceHost({
    stop: () => {
      isFolderThere.push(existsSync(folder));

      return Promise.resolve();
    },
  });

  onTestFinished(() => {
    expect({ isFolderThere, isFolderLeft: existsSync(folder) }).toStrictEqual({
      isFolderThere: [true],
      isFolderLeft: false,
    });
  });
});

test('it offers the conversation and a task the code tools when it is given a code runner', async () => {
  const fake = createFakeCodeRuntime(runFakeLines);

  const testHost = await startAssistantTestHost(
    [
      { text: 'Compared.', when: (request) => request.system.includes('Compare kettles') },
      { text: 'Noted.', when: (request) => !request.system.includes('Compare kettles') },
    ],
    { codeRunner: { runtime: fake.runtime, image: 'code-test' } },
  );

  await testHost.nixie.you.act('tasks.create', {
    name: 'Compare kettles',
    brief: 'Compare three kettles and report the quietest.',
  });

  await testHost.nixie.you.act('conversation.post', { text: 'Plant the garlic in March.' });

  // The conversation asks a third time once it hears the task's report, which this test leaves out.
  const requests = await waitFor(() => {
    const first = testHost.scripted.requests.slice(0, 2);

    expect(first).toHaveLength(2);

    return first;
  });

  const readCodeTools = (isTask: boolean) =>
    requests
      .filter((request) => request.system.includes('Compare kettles') === isTask)
      .flatMap((request) => request.tools.map((tool) => tool.name))
      .filter((name) => /^(?:code_|files_send)/u.test(name))
      .toSorted();

  expect({ conversation: readCodeTools(false), task: readCodeTools(true) }).toStrictEqual({
    conversation: ['code_forget', 'code_read_sent', 'code_run', 'files_send'],
    task: ['code_forget', 'code_read_sent', 'code_run', 'files_send'],
  });
});

test('it offers no code_run with no code runner, even to a task you gave it, and still lets the conversation send a file', async () => {
  const testHost = await startAssistantTestHost(
    [
      { text: 'Compared.', when: (request) => request.system.includes('Compare kettles') },
      { text: 'Noted.', when: (request) => !request.system.includes('Compare kettles') },
    ],
    {},
  );

  const created = await testHost.nixie.you.act('tasks.create', {
    name: 'Compare kettles',
    brief: 'Compare three kettles and report the quietest.',
    actions: ['code_run', 'time_now'],
    when: { on: 'time.at', match: { at: Date.now() + 3_600_000 } },
  });

  invariant(created.kind === 'done', `the create ended ${created.kind}`);

  // Your yes, without which no start of the task works.
  const card = await waitFor(async () => {
    const open = await testHost.nixie.you.act('kernel.questions', { state: 'open' });

    invariant(open.kind === 'done', `the questions read ended ${open.kind}`);

    const [question] = open.value;

    invariant(question?.description.kind === 'drawn', 'the card is open');

    return { id: question.id, version: question.description.version };
  });

  const answered = await testHost.nixie.you.act('kernel.answer', {
    questionID: card.id,
    choice: 'approve',
    seenDescriptionVersion: card.version,
  });

  invariant(answered.kind === 'done', `the yes ended ${answered.kind}`);

  await testHost.nixie.you.act('conversation.post', { text: 'Plant the garlic in March.' });

  testHost.advanceClock(3_600_000);

  // The conversation asks a third time once it hears the task's report, which this test leaves out.
  const requests = await waitFor(() => {
    const first = testHost.scripted.requests.slice(0, 2);

    expect(first).toHaveLength(2);

    return first;
  });

  const readCodeTools = (isTask: boolean) =>
    requests
      .filter((request) => request.system.includes('Compare kettles') === isTask)
      .flatMap((request) => request.tools.map((tool) => tool.name))
      .filter((name) => /^(?:code_|files_send)/u.test(name))
      .toSorted();

  expect({
    conversation: readCodeTools(false),
    task: readCodeTools(true),
  }).toStrictEqual({ conversation: ['code_forget', 'code_read_sent', 'files_send'], task: [] });
});

test("it leaves out of a new task's tools a code tool you named with no code runner", async () => {
  const testHost = await startAssistantTestHost([{ text: 'Noted.' }], {});

  const created = await testHost.nixie.you.act('tasks.create', {
    name: 'Compare kettles',
    brief: 'Compare three kettles and report the quietest.',
    actions: ['code_run', 'time_now'],
  });

  invariant(created.kind === 'done', `the create ended ${created.kind}`);

  // Every task with memory reads it.
  expect(created.value).toMatchObject({
    kind: 'created',
    tools: ['time_now', 'memory_recall', 'memory_list_unused'],
  });
});
