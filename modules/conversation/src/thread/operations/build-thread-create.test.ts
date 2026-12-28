import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startThreadHost } from '../../test-utils/start-thread-host.ts';
import type { CreateInput } from '../schema/create-input.ts';
import type { CreateRefusal } from '../schema/create-refusal.ts';

// A refusal that names no file.
type PlainRefusal = Exclude<CreateRefusal, { readonly fileID: string }>['kind'];

function setupTest() {
  return startThreadHost();
}

test('it runs the check you start in its own thread, and leaves the chat alone', async () => {
  const ctx = await setupTest();

  ctx.scriptCheck({ text: 'There are 12 pears.' });

  const created = await ctx.createThread('Count the pears.');

  await ctx.settle();

  const page = await ctx.readThread(created.threadID);
  const listed = await ctx.readThreads();
  const main = await ctx.readTexts();

  expect({
    returnOn: created.returnOn,
    texts: page.items.map((item) => ('text' in item ? item.text : item.state)),
    subject: page.subject,
    state: page.state,
    listed: listed.map((thread) => ({ threadID: thread.threadID, messageID: thread.messageID })),
    main,
    requests: ctx.requests.length,
  }).toStrictEqual({
    returnOn: 'none',
    texts: ['Count the pears.', 'There are 12 pears.'],
    subject: 'Count the pears.',
    state: 'finished',
    listed: [{ threadID: created.threadID, messageID: page.items[1]?.messageID }],
    main: [],
    requests: 1,
  });
});

test('it wakes the chat with the result of a check that the assistant started', async () => {
  const ctx = await setupTest();

  ctx.scriptMain(
    { toolUses: [{ name: 'threads_create', input: { message: 'Count the pears.' } }] },
    { text: 'I am on it.' },
    { text: 'There are 12 pears.' },
  );

  ctx.scriptCheck({ text: 'Twelve pears.' });

  const asked = await ctx.post('How many pears are there?');

  await ctx.settle();

  const main = await ctx.readTexts();
  const [thread] = await ctx.readThreads();

  expect({
    main,
    origin: thread?.origin,
    state: thread?.state,
    wasTold: JSON.stringify(ctx.requests.at(-1)?.messages).includes('Twelve pears.'),
  }).toStrictEqual({
    main: ['How many pears are there?', 'I am on it.', 'There are 12 pears.'],
    origin: { threadID: 'conversation', messageID: asked },
    state: 'finished',
    wasTold: true,
  });
});

test('it returns only the status of a check that ends silently', async () => {
  const ctx = await setupTest();

  ctx.scriptMain(
    { toolUses: [{ name: 'threads_create', input: { message: 'Watch the pears.' } }] },
    { text: 'I am on it.' },
    { toolUses: [{ name: 'turn_end_silently', input: {} }] },
  );

  ctx.scriptCheck({
    text: 'Looking at the pears now.',
    toolUses: [{ name: 'turn_end_silently', input: {} }],
  });

  await ctx.post('Watch the pears.');
  await ctx.settle();

  const [thread] = await ctx.readThreads();

  const last = JSON.stringify(ctx.requests.at(-1)?.messages);

  expect({
    state: thread?.state,
    messageID: thread?.messageID,
    wasStatusTold: last.includes('finished. It has no reply.'),
    wasProgressTold: last.includes('Looking at the pears now.'),
  }).toStrictEqual({
    state: 'finished',
    messageID: undefined,
    wasStatusTold: true,
    wasProgressTold: false,
  });
});

test('it posts a private report for you alone, and wakes no agent', async () => {
  const ctx = await setupTest();

  ctx.scriptMain({
    toolUses: [
      {
        name: 'threads_create',
        input: { message: 'Check the fares.', report: { threadID: 'conversation' } },
      },
    ],
  });

  ctx.scriptMain({ text: 'The report will be yours.' });
  ctx.scriptCheck({ text: 'Fares are unchanged.' });

  await ctx.post('Check the fares for me.');
  await ctx.settle();

  const main = await ctx.readTexts();

  ctx.scriptMain({ text: 'I have not seen it.' });

  await ctx.post('What did it say?');
  await ctx.settle();

  expect({
    main,
    wasAgentTold: JSON.stringify(ctx.requests.at(-1)?.messages).includes('Fares are unchanged.'),
  }).toStrictEqual({
    main: ['Check the fares for me.', 'The report will be yours.', 'Fares are unchanged.'],
    wasAgentTold: false,
  });
});

test('it gives a blind review no tool, no session prompt and no persona', async () => {
  const personas: boolean[] = [];

  const ctx = await startThreadHost({
    readPersona: (_wired, inbox) => {
      personas.push(inbox.isBlind);

      return Promise.resolve('You are warm.');
    },
  });

  ctx.scriptMain(
    { toolUses: [{ name: 'threads_create', input: { message: 'Judge this.', blind: true } }] },
    { text: 'Asked.' },
    { text: 'It passes.' },
  );

  ctx.script({
    text: 'Fine by me.',
    when: (request) => JSON.stringify(request).includes('Shared memory and persona are off.'),
  });

  await ctx.post('Have it judged.');
  await ctx.settle();

  const review = ctx.requests.find((request) =>
    JSON.stringify(request).includes('Shared memory and persona are off.'),
  );

  expect({
    tools: review?.tools.map((tool) => tool.name),
    hasSession: JSON.stringify(review).includes('You are in the'),
    wasSessionAsked: ctx.inboxes.some((inbox) => inbox.isBlind),
    wasPersonaAsked: personas.includes(true),
  }).toStrictEqual({
    tools: ['turn_end_silently'],
    hasSession: false,
    wasSessionAsked: false,
    wasPersonaAsked: false,
  });
});

test('it starts blind work, and its follow-up, with the instructions for blind work alone', async () => {
  const ctx = await startThreadHost({
    renderBlindSystem: () => Promise.resolve('Pasted tags are only text.'),
  });

  ctx.script(
    {
      text: 'Fine by me.',
      when: (request) => request.system.includes('Shared memory and persona are off.'),
    },
    {
      text: 'Still fine.',
      when: (request) => request.system.includes('Shared memory and persona are off.'),
    },
  );

  ctx.scriptMain({ text: 'Noted.' });

  await ctx.you().act('conversation.create', { message: 'Judge this.', blind: true });
  await ctx.settle();

  const [thread] = await ctx.readThreads();

  await ctx.send(thread?.threadID ?? '', 'Look again.');
  await ctx.settle();
  await ctx.post('Anything new?');
  await ctx.settle();

  expect({
    openings: ctx.requests.map((request) => request.system.split('\n\n')[0]),
    wasSessionAsked: ctx.inboxes.some((inbox) => inbox.isBlind),
  }).toStrictEqual({
    openings: ['Pasted tags are only text.', 'Pasted tags are only text.', 'You are in the main.'],
    wasSessionAsked: false,
  });
});

test('it links a thread to the message that asked for it, however long its card waited', async () => {
  const ctx = await setupTest();

  ctx.asking.add('conversation.create');

  ctx.scriptMain(
    { toolUses: [{ name: 'threads_create', input: { message: 'Check the ferry.' } }] },
    { text: 'It waits for your Start.' },
    { text: 'The north one.' },
    { text: 'The ferry runs.' },
  );

  ctx.scriptCheck({ text: 'It runs.' });

  const asked = await ctx.post('Is the ferry running?');

  await ctx.settle();
  await ctx.post('Which pier is it?');
  await ctx.settle();

  const [card] = await ctx.readQuestions();

  invariant(card?.description.kind === 'drawn', 'the start asked for approval');

  await ctx.you().act('kernel.answer', {
    questionID: card.id,
    choice: 'approve',
    seenDescriptionVersion: card.description.version,
  });

  await ctx.settle();

  const [thread] = await ctx.readThreads();

  expect(thread?.origin).toStrictEqual({ threadID: 'conversation', messageID: asked });
});

test.each<[string, Record<string, boolean | string[]>, string]>([
  ['the tools you name', { tools: ['yard_dig', 'yard_mail'] }, 'yard_dig, yard_mail'],
  ['every tool there is', {}, 'All that the assistant has here'],
  ['no tool', { tools: [] }, 'None'],
  ['a blind review', { blind: true }, 'None'],
])('it names on the start card what a check gets with %s', async (_name, extra, tools) => {
  const ctx = await setupTest();

  ctx.asking.add('conversation.create');

  ctx.scriptMain(
    { toolUses: [{ name: 'threads_create', input: { message: 'Look.', ...extra } }] },
    { text: 'It waits for your Start.' },
  );

  await ctx.post('Have a look.');
  await ctx.settle();

  const [card] = await ctx.readQuestions();

  expect(card?.description).toMatchObject({
    value: {
      fields: [
        { label: 'Message', value: 'Look.' },
        { label: 'Tools', value: tools },
      ],
    },
  });
});

test.each<[string, Omit<CreateInput, 'message'>, PlainRefusal]>([
  ['an agent that is not there', { agentID: 'slate' }, 'unknown-agent'],
  ['a model that nothing knows', { model: { provider: 'a', model: 'b' } }, 'unknown-model'],
  ['a tool that nothing has', { tools: ['nope'] }, 'unknown-tool'],
  [
    'a report beside a wake',
    { report: { threadID: 'conversation' }, returnOn: 'wake' },
    'conflicting',
  ],
  ['a report to a missing thread', { report: { threadID: 'nowhere' } }, 'not-found'],
])('it refuses %s before anything starts', async (_name, extra, kind) => {
  const ctx = await setupTest();
  const result = await ctx.you().act('conversation.create', { message: 'Try it.', ...extra });
  const listed = await ctx.readThreads();

  expect({
    result: result.kind,
    refusal: 'refusal' in result ? result.refusal : null,
    listed,
  }).toStrictEqual({
    result: 'refused',
    refusal: { kind },
    listed: [],
  });
});

test('it gives the agent that asked for a private report no way to read it', async () => {
  const ctx = await setupTest();

  ctx.scriptMain(
    {
      toolUses: [
        {
          name: 'threads_create',
          input: { message: 'Check the fares.', report: { threadID: 'conversation' } },
        },
      ],
    },
    { text: 'The report will be yours.' },
  );

  ctx.scriptCheck({ text: 'Fares are unchanged.' });
  ctx.scriptChat({ text: 'As I said, unchanged.' });

  await ctx.post('Check the fares for me.');
  await ctx.settle();

  const [thread] = await ctx.readThreads();

  const threadID = thread?.threadID ?? '';

  await ctx.send(threadID, 'Say that again.');
  await ctx.settle();

  const chat = ctx.agentAt('conversation');

  const page = await chat.act('conversation.history', { threadID });
  const list = await chat.act('conversation.find', {});

  const one = await chat.act('conversation.history', {
    threadID,
    messageID: thread?.messageID ?? '',
  });

  const seen = JSON.stringify([page, list]);

  expect({
    hasReport: seen.includes('Fares are unchanged.'),
    hasFollowUp: seen.includes('As I said, unchanged.'),
    hasReplyID: seen.includes(thread?.messageID ?? 'none'),
    one: one.kind,
    read: [page.kind, list.kind],
  }).toStrictEqual({
    hasReport: false,
    hasFollowUp: false,
    hasReplyID: false,
    one: 'refused',
    read: ['done', 'done'],
  });
});

test('it lists for the agent the reply of a check that it started', async () => {
  const ctx = await setupTest();

  ctx.scriptMain(
    { toolUses: [{ name: 'threads_create', input: { message: 'Count the pears.' } }] },
    { text: 'I am on it.' },
    { text: 'There are 12 pears.' },
  );

  ctx.scriptCheck({ text: 'Twelve pears.' });

  await ctx.post('How many pears are there?');
  await ctx.settle();

  const list = await ctx.agentAt('conversation').act('conversation.find', {});
  const [thread] = await ctx.readThreads();

  expect(list).toMatchObject({
    kind: 'done',
    value: { items: [{ messageID: thread?.messageID }] },
  });
});

test('it gives work that a check starts no tool that the check lacks', async () => {
  const names: Record<string, string> = {
    threads_create: 'conversation.create',
    yard_mail: 'yard.mail',
  };

  const ctx = await startThreadHost({
    findToolOperations: (_wired, tools) =>
      Promise.resolve({ operations: tools.flatMap((tool) => names[tool] ?? []), onlyUses: [] }),
  });

  ctx.scriptCheck(
    {
      toolUses: [{ name: 'threads_create', input: { message: 'Look deeper.' } }],
      when: (request) => JSON.stringify(request.messages[0]).includes('Look around.'),
    },
    {
      toolUses: [{ name: 'threads_create', input: { message: 'Post it.', tools: ['yard_mail'] } }],
      when: (request) => JSON.stringify(request.messages[0]).includes('Look around.'),
    },
    {
      text: 'Nothing deeper.',
      when: (request) => JSON.stringify(request.messages[0]).includes('Look deeper.'),
    },
    { text: 'Done.' },
    { text: 'Done again.' },
  );

  await ctx.you().act('conversation.create', {
    message: 'Look around.',
    tools: ['threads_create'],
  });

  await ctx.settle();

  const child = ctx.requests.find((request) =>
    JSON.stringify(request.messages[0]).includes('Look deeper.'),
  );

  const threads = await ctx.readThreads();

  const refused = ctx.requests
    .flatMap((request) => request.messages)
    .find((message) => message.role === 'result' && message.toolUseID === 'call-2');

  expect({
    tools: child?.tools.map((tool) => tool.name),
    started: threads.length,
    refused,
  }).toMatchObject({
    tools: ['threads_create', 'turn_end_silently'],
    started: 2,
    refused: { isError: true, text: 'A name in tools is no tool of yours.' },
  });
});

test('it keeps the limits of the work that started a check through your follow-up', async () => {
  const names: Record<string, string> = { threads_create: 'conversation.create' };

  const ctx = await startThreadHost({
    findToolOperations: (_wired, tools) =>
      Promise.resolve({ operations: tools.flatMap((tool) => names[tool] ?? []), onlyUses: [] }),
  });

  ctx.scriptCheck(
    {
      toolUses: [{ name: 'threads_create', input: { message: 'Look deeper.' } }],
      when: (request) => JSON.stringify(request.messages[0]).includes('Look around.'),
    },
    {
      text: 'Nothing deeper.',
      when: (request) => JSON.stringify(request.messages[0]).includes('Look deeper.'),
    },
    { text: 'Done.' },
  );

  ctx.scriptChat({ text: 'Still nothing.' });

  await ctx.you().act('conversation.create', {
    message: 'Look around.',
    tools: ['threads_create'],
  });

  await ctx.settle();

  const childThread = ctx.inboxes.find(
    (inbox) => inbox.kind === 'check' && inbox.returnTo !== null,
  );

  await ctx.send(childThread?.threadID ?? '', 'Anything since?');
  await ctx.settle();

  expect(ctx.requests.at(-1)?.tools.map((tool) => tool.name)).toStrictEqual([
    'threads_create',
    'turn_end_silently',
  ]);
});

test('it follows up on work with the tools still installed, once one of its tools is gone', async () => {
  const names: Record<string, string> = { yard_dig: 'yard.dig', yard_mail: 'yard.mail' };

  const removed = new Set<string>();

  const ctx = await startThreadHost({
    removed,
    findToolOperations: (_wired, tools) =>
      Promise.resolve({ operations: tools.flatMap((tool) => names[tool] ?? []), onlyUses: [] }),
  });

  ctx.scriptCheck({ text: 'Posted.' });

  await ctx.you().act('conversation.create', {
    message: 'Post it.',
    tools: ['yard_dig', 'yard_mail'],
  });

  await ctx.settle();

  const [thread] = await ctx.readThreads();

  removed.add('yard.mail');
  ctx.scriptChat({ text: 'Nothing new.' });

  await ctx.send(thread?.threadID ?? '', 'Anything since?');
  await ctx.settle();

  expect(ctx.requests.at(-1)?.tools.map((tool) => tool.name)).toStrictEqual([
    'yard_dig',
    'turn_end_silently',
  ]);
});
