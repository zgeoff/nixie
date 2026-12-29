import { expect, test } from 'bun:test';
import type { ModelRequest } from '@heynixie/agent';
import type { ScriptedReply } from '@heynixie/agent/test-utils';
import { createStandInService } from '@heynixie/coding/test-utils';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { InputOf } from '@heynixie/kernel/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { collectToolTextIssues } from '../loop/test-utils/collect-tool-text-issues.ts';
import { startAssistantTestHost } from '../loop/test-utils/start-assistant-test-host.ts';
import type { NixieOperations } from '../start/build-nixie-features.ts';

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

  const assistant = testHost.nixie.host.capability(
    testHost.nixie.actors.assistant,
    ['coding.start', 'coding.steer', 'coding.stop', 'coding.find-sessions'],
    { cause: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }] },
  );

  const readQuestions = async () => {
    const listed = await you.act('kernel.questions', { state: 'open' });

    invariant(listed.kind === 'done', JSON.stringify(listed));

    return listed.value;
  };

  const taskName = 'Mend the fences';

  const isOfTask = (request: ModelRequest) =>
    request.system.includes(`You are "${taskName}", a task`);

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
    requests: testHost.scripted.requests,
    you,
    assistant,
    readQuestions,

    // Waits until a message of the conversation holds these words. Each look moves the clock, so the
    // next read of what the sessions did is always due.
    waitForMessage: (words: string) =>
      waitFor(async () => {
        testHost.advanceClock(1000);

        const read = await you.act('conversation.read', {});

        expect(JSON.stringify(read)).toContain(words);
      }),
    start: (url: string) =>
      assistant.act('coding.start', {
        name: 'Fix the gate',
        brief: 'Make the gate close.',
        repo: { url, ref: 'main' },
      }),

    // Makes a task that waits for messages and may start sessions, and says yes to its one card.
    createApprovedTask: async (places: readonly string[]) => {
      const created = await you.act('tasks.create', {
        name: taskName,
        brief: 'Start a session for each fence.',
        ongoing: true,
        actions: ['coding_start'],
        places: [...places],
      });

      invariant(created.kind === 'done', JSON.stringify(created));

      await waitFor(async () => {
        const questions = await readQuestions();

        expect(questions).toHaveLength(1);
      });

      const card = await approveOne();

      invariant(card.kind === 'done', JSON.stringify(card));

      return created.value.taskID;
    },

    // Has the task start a session, and waits until its model has read how that went.
    startInTask: async (taskID: InputOf<NixieOperations['tasks.post']>['to'], url: string) => {
      const readRequests = () => testHost.scripted.requests.filter((request) => isOfTask(request));

      testHost.scripted.push(
        {
          toolUses: [
            {
              name: 'coding_start',
              input: {
                name: 'Mend a fence',
                brief: 'Make the fence stand.',
                repo: { url, ref: 'main' },
              },
            },
          ],
          stop: 'tool_uses',
          when: isOfTask,
        },
        { text: 'I looked after the fence.', when: isOfTask },
      );

      const posted = await you.act('tasks.post', { to: taskID, text: 'The next fence, please.' });

      invariant(posted.kind === 'done', JSON.stringify(posted));

      await waitFor(() => {
        expect(readRequests()).toHaveLength(2);
      });

      return readRequests().at(-1)?.messages.at(-1);
    },
    approveOne,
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

test('it starts a session of a task with no second card from a host among the places you said yes to', async () => {
  const ctx = await setupTest();
  const taskID = await ctx.createApprovedTask(['repository-host Far.example']);

  await ctx.startInTask(taskID, 'https://far.example/garden/fence.git');

  expect({
    questions: await ctx.readQuestions(),
    sessions: ctx.outside.listSessions().length,
  }).toStrictEqual({ questions: [], sessions: 1 });
});

test('it asks for a start of a task from a host that its places leave out', async () => {
  const ctx = await setupTest();
  const taskID = await ctx.createApprovedTask(['repository-host far.example']);

  await ctx.startInTask(taskID, 'https://stranger.example/garden/fence.git');

  const questions = await ctx.readQuestions();

  expect({
    asked: questions.map((question) => question.operation),
    sessions: ctx.outside.listSessions(),
  }).toStrictEqual({ asked: ['coding.start'], sessions: [] });
});

test('it never starts a session of a task from a host you blocked since your yes to it', async () => {
  const ctx = await setupTest();
  const taskID = await ctx.createApprovedTask(['repository-host far.example']);

  await ctx.you.act('places.block', { place: 'far.example' });

  const result = await ctx.startInTask(taskID, 'https://far.example/garden/fence.git');

  expect({
    result,
    questions: await ctx.readQuestions(),
    sessions: ctx.outside.listSessions(),
  }).toStrictEqual({
    result: expect.objectContaining({ role: 'result', isError: true }),
    questions: [],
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

test('it lists a started session beside the tasks', async () => {
  const ctx = await setupTest();

  await ctx.you.act('places.mark', { places: [{ place: 'code.example' }] });
  await ctx.start('https://code.example/garden/gate.git');

  const listed = await ctx.you.act('tasks.list', {});

  expect(listed).toMatchObject({
    kind: 'done',
    value: {
      otherWork: [
        {
          label: 'Coding sessions',
          rows: [{ name: 'Fix the gate', how: 'started', state: 'Running', waitsForYou: false }],
        },
      ],
    },
  });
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
  const ctx = await setupTest([{ text: 'Noted.' }, { text: 'I am here.' }]);

  await ctx.you.act('places.mark', { places: [{ place: 'code.example' }] });

  const started = await ctx.start('https://code.example/garden/gate.git');

  invariant(started.kind === 'done', JSON.stringify(started));

  const codingID = started.value.codingID;

  const limit = await ctx.you.act('conversation.set-wake-limit', { times: 1 });

  invariant(limit.kind === 'done', JSON.stringify(limit));

  await ctx.assistant.act('coding.steer', { codingID, text: 'Use oak.' });

  ctx.outside.say('session-1', { kind: 'note', label: 'blocked', text: 'The oak is wet.' });

  await ctx.waitForMessage('Noted.');
  await ctx.assistant.act('coding.steer', { codingID, text: 'Use pine.' });

  ctx.outside.say('session-1', { kind: 'note', label: 'blocked', text: 'The pine is wet.' });

  await ctx.waitForMessage('The pine is wet.');
  await ctx.you.act('conversation.post', { text: 'How is the gate?' });
  await ctx.waitForMessage('I am here.');

  const last = JSON.stringify(ctx.requests[1]?.messages);

  expect({ requests: ctx.requests.length, last }).toStrictEqual({
    requests: 2,
    last: expect.toIncludeMultiple(['The pine is wet.', 'How is the gate?']),
  });
});

test('it offers every coding tool once a service is connected, in words that name only tools it offers', async () => {
  const ctx = await setupTest([{ text: 'Noted.' }]);

  await ctx.you.act('conversation.post', { text: 'The gate is broken.' });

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

test('it tells the assistant how a task names the host its sessions start from', async () => {
  const ctx = await setupTest([{ text: 'Noted.' }]);

  await ctx.you.act('conversation.post', { text: 'The gate is broken.' });

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(1);
  });

  const tool = ctx.requests[0]?.tools?.find((offered) => offered.name === 'coding_start');

  expect(tool?.description).toInclude(
    'in the places of tasks_create, such as "repository-host code.example"',
  );
});

test('it brings the memories that bear on a start before the next request', async () => {
  const ctx = await setupTest([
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
    const kept = await ctx.you.act('memory.remember', {
      text,
      gist: 'a fact',
      topic: 'Home',
      subject: 'owner',
      sourceIDs: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }],
    });

    invariant(kept.kind === 'done', JSON.stringify(kept));
  }

  await ctx.you.act('conversation.post', { text: 'Go on, please.' });

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(2);
  });

  const holding = ctx.requests.map((request) =>
    JSON.stringify(request.messages).includes('The orchard gate hangs on brass hinges'),
  );

  expect(holding).toStrictEqual([false, true]);
});
