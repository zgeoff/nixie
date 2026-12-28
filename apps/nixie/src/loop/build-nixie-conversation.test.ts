import { expect, test } from 'bun:test';
import type { ModelRequest } from '@heynixie/agent';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { BLIND_SYSTEM_PROMPT, IDLE_WAKE_SENTENCE } from './constants.ts';
import { startAssistantTestHost } from './test-utils/start-assistant-test-host.ts';
import type { AssistantTestHostOptions } from './test-utils/start-assistant-test-host.ts';

async function setupTest(options: AssistantTestHostOptions = {}) {
  const testHost = await startAssistantTestHost([], { ...options, isStoreInMemory: true });

  const nixie = testHost.nixie;
  const scripted = testHost.scripted;
  const brief = 'Price the sailings with a bike.';

  // Only the check's own transcript has the brief as a message to it.
  const isCheckRequest = (request: ModelRequest) =>
    request.messages.some((message) => message.role === 'user' && message.text.includes(brief));

  const readMainTexts = async () => {
    const read = await nixie.you.act('conversation.read', {});

    invariant(read.kind === 'done', `the read ended ${read.kind}`);

    return read.value.map((message) => (message.state === 'present' ? message.text : null));
  };

  const readHistory = async (threadID: string) => {
    const read = await nixie.you.act('conversation.history', { threadID });

    invariant(read.kind === 'done' && 'items' in read.value, `the history ended ${read.kind}`);

    return read.value;
  };

  const readOpenQuestions = async () => {
    const read = await nixie.you.act('kernel.questions', { state: 'open' });

    invariant(read.kind === 'done', `the questions read ended ${read.kind}`);

    return read.value;
  };

  const readState = async (threadID: string) => {
    const history = await readHistory(threadID);

    return history.state;
  };

  const readTexts = async (threadID: string) => {
    const history = await readHistory(threadID);

    return history.items.map((message) => (message.state === 'present' ? message.text : null));
  };

  return {
    nixie,
    scripted,
    usedModels: testHost.usedModels,
    isCheckRequest,

    readThreadIDs: async () => {
      const found = await nixie.you.act('conversation.find', { originThreadID: 'conversation' });

      invariant(found.kind === 'done', `the find ended ${found.kind}`);

      return found.value.items.map((thread) => thread.threadID);
    },

    // Only the prompt of the task of this name holds it.
    isAuditRequest: (request: ModelRequest) => request.system.includes('Audit the day'),
    readHistory,
    readMainTexts,
    readOpenQuestions,
    readState,
    readTexts,

    // Asks in the main chat for a comparison. The assistant starts it as a thread of its own, whose
    // one change waits for your yes.
    startCheck: async () => {
      scripted.push(
        {
          when: (request) => !isCheckRequest(request),
          toolUses: [
            {
              name: 'threads_create',
              input: {
                message: brief,
                tools: ['instructions_edit'],
              },
            },
          ],
        },
        {
          when: isCheckRequest,
          toolUses: [
            {
              name: 'instructions_edit',
              input: {
                prompt: 'session',
                part: 'conversation',
                version: null,
                append: 'Quote each fare with the bike.',
                reason: 'Fares without the bike mislead.',
              },
            },
          ],
        },
        { when: isCheckRequest, text: 'That change waits for your yes.' },
        { when: (request) => !isCheckRequest(request), text: 'I started a check.' },
      );

      await nixie.you.act('conversation.post', { text: 'Compare the Saturday sailings.' });

      await waitFor(async () => {
        const open = await readOpenQuestions();

        expect(scripted.countLeft()).toBe(0);
        expect(open).toHaveLength(1);
      });

      const found = await nixie.you.act('conversation.find', { originThreadID: 'conversation' });

      invariant(found.kind === 'done', `the find ended ${found.kind}`);

      const [thread] = found.value.items;

      const [question] = await readOpenQuestions();

      invariant(
        thread !== undefined && question?.description.kind === 'drawn',
        'one thread waits on one card',
      );

      return {
        threadID: thread.threadID,
        questionID: question.id,
        version: question.description.version,
        question,
      };
    },
  };
}

test('it offers a check only the tools that its create named', async () => {
  const ctx = await setupTest();

  await ctx.startCheck();

  const offered = ctx.scripted.requests.find(ctx.isCheckRequest)?.tools.map((tool) => tool.name);

  expect(offered).toContain('instructions_edit');
  expect(offered).not.toContain('memory_remember');
  expect(offered).not.toContain('notebook_write');
  expect(offered).not.toContain('tasks_create');
});

test("it asks about a check's action as the assistant, under the check's own inbox", async () => {
  const ctx = await setupTest();
  const check = await ctx.startCheck();

  const inboxes = check.question.cause.filter((subject) => subject.type === 'threads.thread');

  expect({ actorID: check.question.actorID, inboxes }).toStrictEqual({
    actorID: ctx.nixie.actors.assistant.id,
    inboxes: [{ type: 'threads.thread', id: expect.stringMatching(/^conversation-inbox\//u) }],
  });
});

test('it answers in a thread whose check waits for your yes, and keeps the card as it was', async () => {
  const ctx = await setupTest();
  const check = await ctx.startCheck();

  ctx.scripted.push({ when: ctx.isCheckRequest, text: 'I will count the bike both ways.' });

  await ctx.nixie.you.act('conversation.send', {
    threadID: check.threadID,
    message: 'Both ways, please.',
  });

  await waitFor(async () => {
    const texts = await ctx.readTexts(check.threadID);

    expect(texts).toContain('I will count the bike both ways.');
  });

  const history = await ctx.readHistory(check.threadID);
  const [question] = await ctx.readOpenQuestions();
  const main = await ctx.readMainTexts();

  expect({
    state: history.state,
    cards: history.questionIDs,
    questionID: question?.id,
    version: question?.description.kind === 'drawn' ? question.description.version : null,
    main,
  }).toStrictEqual({
    state: 'waiting',
    cards: [check.questionID],
    questionID: check.questionID,
    version: check.version,
    main: ['Compare the Saturday sailings.', 'I started a check.'],
  });
});

test("it returns a finished check's result to the main chat, which may stay silent", async () => {
  const ctx = await setupTest();
  const check = await ctx.startCheck();

  ctx.scripted.push(
    { when: ctx.isCheckRequest, text: 'The morning boat is $42 with the bike.' },
    {
      when: (request) => !ctx.isCheckRequest(request),
      toolUses: [{ name: 'turn_end_silently', input: {} }],
    },
  );

  await ctx.nixie.you.act('kernel.answer', {
    questionID: check.questionID,
    choice: 'approve',
    seenDescriptionVersion: check.version,
  });

  await waitFor(async () => {
    expect(ctx.scripted.countLeft()).toBe(0);

    const state = await ctx.readState(check.threadID);

    expect(state).toBe('finished');
  });

  const returned = ctx.scripted.requests.findLast((request) => !ctx.isCheckRequest(request));

  expect(JSON.stringify(returned?.messages)).toContain('The morning boat is $42 with the bike.');

  const main = await ctx.readMainTexts();

  expect(main).toStrictEqual(['Compare the Saturday sailings.', 'I started a check.']);
});

test('it posts what the assistant says about a returned result in the main chat', async () => {
  const ctx = await setupTest();
  const check = await ctx.startCheck();

  ctx.scripted.push(
    { when: ctx.isCheckRequest, text: 'The morning boat is $42 with the bike.' },
    { when: (request) => !ctx.isCheckRequest(request), text: 'Take the morning boat.' },
  );

  await ctx.nixie.you.act('kernel.answer', {
    questionID: check.questionID,
    choice: 'approve',
    seenDescriptionVersion: check.version,
  });

  await waitFor(async () => {
    const main = await ctx.readMainTexts();

    expect(main).toStrictEqual([
      'Compare the Saturday sailings.',
      'I started a check.',
      'Take the morning boat.',
    ]);
  });
});

test('it continues the same history after a check finishes, and reports nothing again', async () => {
  const ctx = await setupTest();
  const check = await ctx.startCheck();

  ctx.scripted.push(
    { when: ctx.isCheckRequest, text: 'The morning boat is $42 with the bike.' },
    { when: (request) => !ctx.isCheckRequest(request), text: 'Take the morning boat.' },
  );

  await ctx.nixie.you.act('kernel.answer', {
    questionID: check.questionID,
    choice: 'approve',
    seenDescriptionVersion: check.version,
  });

  await waitFor(async () => {
    expect(ctx.scripted.countLeft()).toBe(0);

    const state = await ctx.readState(check.threadID);

    expect(state).toBe('finished');
  });

  ctx.scripted.push({ text: 'The evening boat adds $12 for the bike.' });

  await ctx.nixie.you.act('conversation.send', {
    threadID: check.threadID,
    message: 'Why is the evening boat dearer?',
  });

  await waitFor(async () => {
    const texts = await ctx.readTexts(check.threadID);

    expect(texts).toContain('The evening boat adds $12 for the bike.');
  });

  const followUp = ctx.scripted.requests.at(-1);

  expect(followUp?.system).toContain('The morning boat is $42 with the bike.');

  const texts = await ctx.readTexts(check.threadID);

  expect(texts).toStrictEqual([
    'Price the sailings with a bike.',
    'That change waits for your yes.',
    'The morning boat is $42 with the bike.',
    'Why is the evening boat dearer?',
    'The evening boat adds $12 for the bike.',
  ]);

  const main = await ctx.readMainTexts();

  expect(main).toStrictEqual([
    'Compare the Saturday sailings.',
    'I started a check.',
    'Take the morning boat.',
  ]);
});

test("it gives the main chat's record read nothing from a check's inbox", async () => {
  const ctx = await setupTest();
  const check = await ctx.startCheck();

  const inbox = check.question.cause.find((subject) => subject.type === 'threads.thread');

  invariant(inbox !== undefined, 'the card names the check inbox');

  ctx.scripted.push(
    { toolUses: [{ name: 'log_read', input: { threadID: inbox.id } }] },
    { text: 'I could not read it.' },
  );

  await ctx.nixie.you.act('conversation.post', { text: 'Read the check’s own log.' });

  await waitFor(async () => {
    const main = await ctx.readMainTexts();

    expect(main).toContain('I could not read it.');
  });

  const result = JSON.stringify(ctx.scripted.requests.at(-1)?.messages.at(-1));

  expect(result).toContain('There is no such thread.');
  expect(result).not.toContain('That change waits for your yes.');
});

test('it gives a blind review none of your context, memory, skills, persona or idle wake text', async () => {
  const ctx = await setupTest({ wakeAfterMs: 3_600_000 });

  const seeded = [
    await ctx.nixie.you.act('instructions.edit', {
      prompt: 'persona',
      version: null,
      body: 'You are Wren.',
    }),
    await ctx.nixie.you.act('instructions.edit', {
      prompt: 'session',
      part: 'conversation',
      version: null,
      append: 'Call every quay Marigold.',
      reason: 'The user names them so.',
    }),
    await ctx.nixie.you.act('memory.remember', {
      gist: 'a note',
      topic: 'Misc',
      sourceIDs: [{ type: 'threads.thread', id: 'conversation' }],
      text: 'The bike is Tangerine.',
      subject: 'owner',
      isPinned: true,
    }),
    await ctx.nixie.you.act('skills.write', {
      name: 'fare-rules',
      files: [
        {
          path: 'SKILL.md',
          text: '---\nname: fare-rules\ndescription: The Periwinkle fare rules.\n---\nAsk the pier.\n',
        },
      ],
    }),
  ];

  ctx.scripted.push(
    {
      when: (request) => !ctx.isCheckRequest(request),
      toolUses: [
        {
          name: 'threads_create',
          input: { message: 'Price the sailings with a bike.', blind: true },
        },
      ],
    },
    { when: ctx.isCheckRequest, text: 'The fares hold up.' },
    { when: (request) => !ctx.isCheckRequest(request), text: 'I asked for a second look.' },
    { when: (request) => !ctx.isCheckRequest(request), text: 'The second look agrees.' },
  );

  await ctx.nixie.you.act('conversation.post', { text: 'Check the fares.' });

  await waitFor(() => {
    expect(ctx.scripted.countLeft()).toBe(0);
  });

  const main = JSON.stringify(
    ctx.scripted.requests.find((request) => !ctx.isCheckRequest(request)),
  );

  const check = ctx.scripted.requests.find(ctx.isCheckRequest);
  const markers = ['Wren', 'Marigold', 'Tangerine', 'Periwinkle', IDLE_WAKE_SENTENCE];

  expect({
    seeded: seeded.map((result) => result.kind),
    main: markers.filter((marker) => main.includes(marker)),
    check: markers.filter((marker) => JSON.stringify(check).includes(marker)),
    tools: check?.tools.map((tool) => tool.name),
    isTold: check?.system.startsWith(BLIND_SYSTEM_PROMPT),
  }).toStrictEqual({
    seeded: ['done', 'done', 'done', 'done'],
    main: markers,
    check: [],
    tools: ['turn_end_silently'],
    isTold: true,
  });
});

test('it runs a thread on a model you chose for tasks, and the main chat on its own', async () => {
  const ctx = await setupTest();

  await ctx.nixie.you.act('models.choose', { task: { provider: 'shed', model: 'orchard-small' } });

  ctx.scripted.push(
    {
      when: (request) => !ctx.isCheckRequest(request),
      toolUses: [
        {
          name: 'threads_create',
          input: {
            message: 'Price the sailings with a bike.',
            tools: [],
            model: { provider: 'shed', model: 'orchard-small' },
          },
        },
      ],
    },
    { when: ctx.isCheckRequest, text: 'The morning boat is $42 with the bike.' },
    { when: (request) => !ctx.isCheckRequest(request), text: 'I started a check.' },
    { when: (request) => !ctx.isCheckRequest(request), text: 'Take the morning boat.' },
  );

  await ctx.nixie.you.act('conversation.post', { text: 'Compare the Saturday sailings.' });

  await waitFor(async () => {
    const [threadID] = await ctx.readThreadIDs();

    invariant(threadID !== undefined, 'the thread is not there yet');

    const state = await ctx.readState(threadID);

    expect(state).toBe('finished');
  });

  const ran = ctx.scripted.requests.map((request, index) => ({
    isCheck: ctx.isCheckRequest(request),
    model: ctx.usedModels[index],
  }));

  expect({
    check: [...new Set(ran.filter((one) => one.isCheck).map((one) => one.model))],
    main: [...new Set(ran.filter((one) => !one.isCheck).map((one) => one.model))],
  }).toStrictEqual({ check: ['orchard-small'], main: ['orchard-large'] });
});

test.each([
  {
    situation: 'you chose for nothing',
    model: { provider: 'shed', model: 'orchard-small' },
  },
  {
    situation: 'would run at an effort it does not take',
    model: { provider: 'home', model: 'orchard-large', effort: 'boundless' },
  },
  {
    situation: 'another upstream would answer',
    model: { provider: 'home', model: 'orchard-large', upstream: 'elsewhere' },
  },
])('it refuses a thread on a model that $situation', async (row) => {
  const ctx = await setupTest();

  ctx.scripted.push(
    {
      when: (request) => !ctx.isCheckRequest(request),
      toolUses: [
        {
          name: 'threads_create',
          input: { message: 'Price the sailings with a bike.', tools: [], model: row.model },
        },
      ],
    },
    { when: (request) => !ctx.isCheckRequest(request), text: 'I could not use that model.' },
  );

  await ctx.nixie.you.act('conversation.post', { text: 'Compare the Saturday sailings.' });

  await waitFor(async () => {
    const main = await ctx.readMainTexts();

    expect(main).toContain('I could not use that model.');
  });

  const threads = await ctx.readThreadIDs();

  const told = JSON.stringify(ctx.scripted.requests.at(-1)?.messages);

  expect({
    threads,
    isTold: told.includes('No model you can use has that name.'),
  }).toStrictEqual({ threads: [], isTold: true });
});

test('it gives a task that may list actions nothing the user said in the main chat', async () => {
  const ctx = await setupTest();

  ctx.scripted.push({ text: 'Noted.' });

  await ctx.nixie.you.act('conversation.post', { text: 'The gate code is Marmalade.' });

  await waitFor(() => {
    expect(ctx.scripted.countLeft()).toBe(0);
  });

  ctx.scripted.push(
    {
      when: ctx.isAuditRequest,
      toolUses: [{ name: 'notebook_write', input: { title: 'Gardenia', body: 'Checked.' } }],
    },
    { when: ctx.isAuditRequest, toolUses: [{ name: 'actions_list', input: {} }] },
    { when: ctx.isAuditRequest, text: 'Listed.' },
    { when: (request) => !ctx.isAuditRequest(request), text: 'The audit is done.' },
  );

  await ctx.nixie.you.act('tasks.create', {
    name: 'Audit the day',
    brief: 'Say what was done.',
    actions: ['actions_list', 'notebook_write'],
  });

  await waitFor(() => {
    expect(ctx.scripted.countLeft()).toBe(0);
  });

  const listed = ctx.scripted.requests.findLast(ctx.isAuditRequest)?.messages ?? [];

  // No search words, so the gate code can only reach a transcript through what a list returned.
  ctx.scripted.push(
    { toolUses: [{ name: 'actions_list', input: {} }] },
    { text: 'You gave the gate code.' },
  );

  await ctx.nixie.you.act('conversation.post', { text: 'What did I say about the gate?' });

  await waitFor(() => {
    expect(ctx.scripted.countLeft()).toBe(0);
  });

  const yours = await ctx.nixie.you.act('kernel.activity', { query: 'Marmalade' });

  invariant(yours.kind === 'done', `your read ended ${yours.kind}`);

  expect({
    didTaskFindItsOwn: JSON.stringify(listed.at(-1)).includes('Gardenia'),
    didTaskFind: JSON.stringify(listed).includes('Marmalade'),
    didChatFind: JSON.stringify(ctx.scripted.requests.at(-1)?.messages.at(-1)).includes(
      'Marmalade',
    ),
    didYouFind: yours.value.records.length > 0,
  }).toStrictEqual({
    didTaskFindItsOwn: true,
    didTaskFind: false,
    didChatFind: true,
    didYouFind: true,
  });
});

test('it gives a check that may list actions nothing the user said in the main chat', async () => {
  const ctx = await setupTest();

  ctx.scripted.push({ text: 'Noted.' });

  await ctx.nixie.you.act('conversation.post', { text: 'The gate code is Marmalade.' });

  await waitFor(() => {
    expect(ctx.scripted.countLeft()).toBe(0);
  });

  ctx.scripted.push(
    {
      when: (request) => !ctx.isCheckRequest(request),
      toolUses: [
        {
          name: 'threads_create',
          input: { message: 'Price the sailings with a bike.', tools: ['actions_list'] },
        },
      ],
    },
    { when: ctx.isCheckRequest, toolUses: [{ name: 'actions_list', input: {} }] },
    { when: ctx.isCheckRequest, text: 'Listed.' },
    { when: (request) => !ctx.isCheckRequest(request), text: 'I started a check.' },
    { when: (request) => !ctx.isCheckRequest(request), text: 'The check is back.' },
  );

  await ctx.nixie.you.act('conversation.post', { text: 'Compare the sailings.' });

  await waitFor(() => {
    expect(ctx.scripted.countLeft()).toBe(0);
  });

  const listed = ctx.scripted.requests.findLast(ctx.isCheckRequest)?.messages ?? [];

  expect({
    didCheckList: listed.length > 1,
    didCheckFind: JSON.stringify(listed).includes('Marmalade'),
  }).toStrictEqual({ didCheckList: true, didCheckFind: false });
});

test('it lists for the main chat the check it started, and nothing the check then did', async () => {
  const ctx = await setupTest();

  await ctx.startCheck();

  const found = await ctx.nixie.host
    .capability(ctx.nixie.actors.assistant, ['kernel.activity'], {
      cause: [{ type: 'threads.thread', id: 'conversation' }],
    })
    .act('kernel.activity', {});

  invariant(found.kind === 'done', `the activity read ended ${found.kind}`);

  const listed = new Set(found.value.records.map((record) => record.operation));

  expect({
    didListStart: listed.has('conversation.create'),
    didListCheckWork: listed.has('instructions.edit'),
  }).toStrictEqual({ didListStart: true, didListCheckWork: false });
});
