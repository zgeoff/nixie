import { expect, test } from 'bun:test';
import type { ScriptedReply } from '@heynixie/agent/test-utils';
import { createStandInService } from '@heynixie/coding/test-utils';
import type { SubjectRef } from '@heynixie/kernel';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { collectToolTextIssues } from '../loop/test-utils/collect-tool-text-issues.ts';
import { startAssistantTestHost } from '../loop/test-utils/start-assistant-test-host.ts';
import { buildAssistantMemory } from '../test-utils/build-assistant-memory.ts';
import { getTestAgent } from '../test-utils/get-test-agent.ts';
import { postTestMessage } from '../test-utils/post-test-message.ts';
import { readTestMessages } from '../test-utils/read-test-messages.ts';
import type { TestThread } from '../test-utils/read-test-thread.ts';

async function setupTest(replies: readonly ScriptedReply[] = []) {
  const outside = createStandInService();

  const testHost = await startAssistantTestHost(replies, {
    codingService: outside.service,
    isStoreInMemory: true,
  });

  const you = testHost.nixie.you;

  const connected = await you.act('coding.connect', {
    url: 'https://coding.example',
    key: 'pear-pear-pear-pear',
    principal: 'nixie',
    targets: ['studio/default'],
  });

  invariant(connected.kind === 'done', JSON.stringify(connected));

  const assistantWith = (cause: readonly SubjectRef[]) =>
    testHost.nixie.host.capability(
      getTestAgent(testHost.nixie),
      ['coding.start', 'coding.steer', 'coding.stop', 'coding.find-sessions'],
      { cause },
    );

  const assistant = assistantWith([{ type: 'threads.thread', id: 'garden-inbox' }]);

  const readQuestions = async () => {
    const listed = await you.act('kernel.questions', { state: 'open' });

    invariant(listed.kind === 'done', JSON.stringify(listed));

    return listed.value;
  };

  const approveOne = async () => {
    const [question] = await readQuestions();

    invariant(question?.description.kind === 'drawn', 'a readable card waits');

    return you.act('kernel.answer', {
      questionID: question.id,
      choice: 'approve',
      seenDescriptionVersion: question.description.version,
    });
  };

  return {
    outside,
    openThread: testHost.openThread,
    assistantIn: (thread: Pick<TestThread, 'cause'>) => assistantWith(thread.cause),
    requests: testHost.scripted.requests,
    you,
    host: testHost.nixie.host,
    actors: testHost.nixie.actors,
    listAgents: testHost.nixie.listAgents,
    assistant,
    readQuestions,
    approveOne,

    // Waits until a message of the conversation holds these words. Each look moves the clock, so the
    // next read of what the sessions did is always due.
    waitForMessage: (words: string) =>
      waitFor(async () => {
        testHost.advanceClock(1000);

        const read = await readTestMessages(you);

        expect(JSON.stringify(read)).toContain(words);
      }),
    start: (url: string) =>
      assistant.act('coding.start', {
        name: 'Fix the gate',
        brief: 'Make the gate close.',
        repo: { url, ref: 'main' },
      }),
  };
}

test('it starts a session from a host you know and asks nothing', async () => {
  const ctx = await setupTest();

  await ctx.you.act('places.mark', { places: [{ place: 'code.example' }] });

  const started = await ctx.start('https://code.example/garden/gate.git');
  const questions = await ctx.readQuestions();

  expect({ kind: started.kind, questions }).toStrictEqual({ kind: 'done', questions: [] });
});

test('it asks once for a start from any other host, and starts one session on your yes', async () => {
  const ctx = await setupTest();
  const started = await ctx.start('https://code.example/garden/gate.git');
  const questions = await ctx.readQuestions();

  await ctx.approveOne();

  await waitFor(() => {
    expect(ctx.outside.listSessions()).toHaveLength(1);
  });

  const left = await ctx.readQuestions();

  expect({ kind: started.kind, asked: questions.length, left }).toStrictEqual({
    kind: 'asked',
    asked: 1,
    left: [],
  });
});

test('it never starts a session from a host you blocked', async () => {
  const ctx = await setupTest();

  await ctx.you.act('places.block', { place: 'code.example' });

  const started = await ctx.start('git@code.example:garden/gate.git');

  expect({ kind: started.kind, sessions: ctx.outside.listSessions() }).toStrictEqual({
    kind: 'denied',
    sessions: [],
  });
});

test('it asks before it joins a session', async () => {
  const ctx = await setupTest();

  ctx.outside.addSession({ sessionID: 'shed', name: 'Paint the shed' });

  const found = await ctx.assistant.act('coding.find-sessions', {});

  invariant(found.kind === 'done' && found.value.sessions[0] !== undefined, 'it found the session');

  const joined = await ctx.assistant.act('coding.start', {
    name: 'Shed door',
    brief: 'Say when it is done.',
    session: found.value.sessions[0].codingID,
  });

  expect(joined.kind).toBe('asked');
});

test('it holds a steer while nixie is paused, and still stops a session', async () => {
  const ctx = await setupTest();

  await ctx.you.act('places.mark', { places: [{ place: 'code.example' }] });

  const started = await ctx.start('https://code.example/garden/gate.git');

  invariant(started.kind === 'done', JSON.stringify(started));

  await ctx.you.act('kernel.pause', {});

  void ctx.assistant.act('coding.steer', { codingID: started.value.codingID, text: 'Use oak.' });

  const stopped = await ctx.you.act('coding.stop', { codingID: started.value.codingID });

  expect({
    stopped: stopped.kind,
    calls: ctx.outside.calls.map((call) => call.call).filter((call) => call !== 'read'),
  }).toStrictEqual({ stopped: 'done', calls: ['start', 'stop'] });
});

test('it uses the conversation wake limit for coding notes and keeps them for the next user turn', async () => {
  const ctx = await setupTest([{ text: 'Morning.' }, { text: 'Noted.' }, { text: 'I am here.' }]);

  await ctx.you.act('places.mark', { places: [{ place: 'code.example' }] });

  const desk = await ctx.openThread();

  const assistant = ctx.assistantIn(desk);

  await ctx.waitForMessage('Morning.');

  const started = await assistant.act('coding.start', {
    name: 'Gate',
    brief: 'Hang it.',
    repo: { url: 'https://code.example/garden/gate.git', ref: 'main' },
  });

  invariant(started.kind === 'done', JSON.stringify(started));

  const codingID = started.value.codingID;

  const limit = await ctx.you.act('conversation.set-wake-limit', { times: 1 });

  invariant(limit.kind === 'done', JSON.stringify(limit));

  await assistant.act('coding.steer', { codingID, text: 'Use oak.' });

  ctx.outside.say('session-1', { kind: 'note', label: 'blocked', text: 'The oak is wet.' });

  await ctx.waitForMessage('Noted.');
  await assistant.act('coding.steer', { codingID, text: 'Use pine.' });

  ctx.outside.say('session-1', { kind: 'note', label: 'blocked', text: 'The pine is wet.' });

  await ctx.waitForMessage('The pine is wet.');

  await postTestMessage(ctx.you, { message: 'How is the gate?' });

  await ctx.waitForMessage('I am here.');

  const last = JSON.stringify(ctx.requests[2]?.messages);

  expect({ requests: ctx.requests.length, last }).toStrictEqual({
    requests: 3,
    last: expect.toIncludeMultiple(['The pine is wet.', 'How is the gate?']),
  });
});

test('it offers every coding tool once a service is connected, in words that name only tools it offers', async () => {
  const ctx = await setupTest([{ text: 'Noted.' }]);

  await postTestMessage(ctx.you, { message: 'The gate is broken.' });

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(1);
  });

  const tools = ctx.requests[0]?.tools ?? [];

  expect({
    coding: tools.map((tool) => tool.name).filter((name) => name.startsWith('coding_')),
    issues: collectToolTextIssues(tools),
  }).toStrictEqual({
    coding: expect.toIncludeSameMembers([
      'coding_choose',
      'coding_close',
      'coding_connect',
      'coding_disconnect',
      'coding_find_sessions',
      'coding_forget',
      'coding_list',
      'coding_message',
      'coding_open',
      'coding_read',
      'coding_read_service',
      'coding_start',
      'coding_steer',
      'coding_stop',
      'coding_watch',
    ]),
    issues: [],
  });
});

test('it brings the memories that bear on a start before the next request', async () => {
  const ctx = await setupTest([
    { text: 'Morning.' },
    {
      toolUses: [
        {
          name: 'coding_start',
          input: {
            name: 'Fix the gate',
            brief: 'Hang the orchard gate on its hinges.',
            repo: { url: 'https://code.example/garden/gate.git', ref: 'main' },
          },
        },
      ],
      stop: 'tool_uses',
    },
    { text: 'It is started.' },
  ]);

  await ctx.you.act('places.mark', { places: [{ place: 'code.example' }] });

  const desk = await ctx.openThread();

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(1);
  });

  // A memory comes only when its words are rare enough among the rest.
  const facts = [
    'The orchard gate hangs on brass hinges',
    'Tea stays in the blue tin',
    'The bus leaves at nine',
    'Lunch is at noon on Sundays',
    'The piano wants tuning each spring',
    'Rain comes from the west',
    'The ladder stands in the cellar',
    'Bread rises overnight',
  ];

  for (const text of facts) {
    const kept = await buildAssistantMemory(ctx, desk).act('memory.remember', {
      text,
      gist: 'a fact',
      topic: 'Home',
      subject: 'owner',
      sourceIDs: [{ type: 'threads.thread', id: desk.inboxID }],
    });

    invariant(kept.kind === 'done', JSON.stringify(kept));
  }

  await ctx.openThread('Go on, please.');

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(3);
  });

  const holding = ctx.requests.map((request) =>
    JSON.stringify(request.messages).includes('The orchard gate hangs on brass hinges'),
  );

  expect(holding).toStrictEqual([false, false, true]);
});
