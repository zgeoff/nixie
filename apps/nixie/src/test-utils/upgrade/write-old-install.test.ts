import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { seedStaleProjections } from '@heynixie/events/test-utils';
import { openInlineStore, throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { createTestStack } from '../create-test-stack.ts';
import { readOldInstall } from './read-old-install.ts';
import { startOldInstall } from './start-old-install.ts';
import { writeOldInstall } from './write-old-install.ts';

async function setupTest() {
  const stack = createTestStack();

  const folder = await mkdtemp(join(tmpdir(), 'nixie-old-install-'));

  stack.defer(() => rm(folder, { recursive: true, force: true }));

  const old = await writeOldInstall(folder);

  return {
    old,

    // Starts the current nixie on the old store, until the test ends or stops it.
    start: async () => {
      const started = await startOldInstall(old);

      stack.defer(started.stop);

      return started;
    },

    // Has the next start build every projection again from the log.
    markProjectionsStale: async () => {
      const store = await openInlineStore(old.store.dataPath, { log: throwHookFailure });

      try {
        await seedStaleProjections(store);
      } finally {
        await store.close();
      }
    },
  };
}

test('it captures who said, asked and was asked what in the old installation', async () => {
  const ctx = await setupTest();

  const seen = ctx.old.seen;

  const roles = new Map(seen.actors.map((actor) => [actor.id, actor.role]));

  const readRole = (actorID: string) => roles.get(actorID) ?? actorID;

  expect({
    conversation: seen.conversation.map((message) => ({
      from:
        message.author.kind === 'actor'
          ? readRole(message.author.actorID)
          : message.author.kind === 'sender' && message.author.sender,
      text: message.state === 'present' ? message.text : null,
    })),
    persona: seen.persona,
    rule: seen.rule?.body,
    tasks: seen.tasks.map((task) => ({
      name: task.name,
      state: task.state,
      actions: task.actions,
      tools: task.tools,
      startsWhen: task.startsWhen,
      nextAtMs: task.nextAtMs,
      report: task.report,
    })),
    questions: seen.questions.map((question) => ({
      operation: question.operation,
      actor: readRole(question.actorID),
      cause: question.cause.map((subject) => subject.type),
      state: question.state.kind,
    })),
    notes: seen.notes,
    origins: seen.origins.map((origin) => ({
      operation: origin.operation,
      actor: readRole(origin.actorID),
      cause: origin.cause.map((subject) => subject.type),
      result: origin.result,
    })),
  }).toStrictEqual({
    conversation: [
      { from: 'owner', text: 'When do the beans want water?' },
      { from: 'assistant', text: 'Water the beans tonight.' },
      { from: 'tasks', text: 'Report from the task "Seed count":\n\nTwelve packets.' },
      { from: 'assistant', text: 'Twelve packets of seed.' },
      { from: 'owner', text: 'Check the greenhouse each evening.' },
      { from: 'assistant', text: 'I will check each evening.' },
    ],
    persona: {
      prompt: 'persona',
      version: 1,
      text: 'You are brisk, and you name the bed you mean.',
    },
    rule: { name: 'ask before a note', ruling: 'ask', effects: ['notebook.write'] },
    tasks: [
      {
        name: 'Seed count',
        state: 'done',
        actions: [],
        tools: [],
        startsWhen: null,
        nextAtMs: null,
        report: 'Twelve packets.',
      },
      {
        name: 'Greenhouse check',
        state: 'waiting',
        actions: ['notebook.write'],
        tools: ['notebook_write', 'memory_recall', 'memory_list_unused'],
        startsWhen: 'every day at 19:00 (UTC)',
        nextAtMs: Date.parse('2026-03-03T19:00:00Z'),
        report: null,
      },
    ],
    questions: [
      {
        operation: 'rules.grant',
        actor: 'system/rules',
        cause: ['threads.thread'],
        state: 'open',
      },
      {
        operation: 'notebook.write',
        actor: 'assistant',
        cause: ['threads.thread', 'tasks.task', 'tasks.run'],
        state: 'open',
      },
    ],
    notes: [],
    origins: [
      {
        operation: 'instructions.edit',
        actor: 'owner',
        cause: ['devices.session'],
        result: 'done',
      },
      {
        operation: 'conversation.post',
        actor: 'owner',
        cause: ['devices.session'],
        result: 'done',
      },
      { operation: 'tasks.create', actor: 'owner', cause: ['devices.session'], result: 'done' },
      {
        operation: 'conversation.post',
        actor: 'owner',
        cause: ['devices.session'],
        result: 'done',
      },
      { operation: 'tasks.create', actor: 'assistant', cause: ['threads.thread'], result: 'done' },
      {
        operation: 'rules.grant',
        actor: 'system/rules',
        cause: ['threads.thread'],
        result: 'asked',
      },
      {
        operation: 'notebook.write',
        actor: 'assistant',
        cause: ['threads.thread', 'tasks.task', 'tasks.run'],
        result: 'asked',
      },
    ],
  });
});

test('it reads the same old installation after a clean restart, and asks the model nothing', async () => {
  const ctx = await setupTest();
  const started = await ctx.start();
  const seen = await readOldInstall(started.connect(ctx.old.token));

  expect({ seen, requests: started.scripted.requests.length }).toStrictEqual({
    seen: ctx.old.seen,
    requests: 0,
  });
});

test('it reads the same old installation after two rebuilds of every projection', async () => {
  const ctx = await setupTest();

  await ctx.markProjectionsStale();

  const first = await ctx.start();

  await first.stop();
  await ctx.markProjectionsStale();

  const second = await ctx.start();
  const seen = await readOldInstall(second.connect(ctx.old.token));

  expect({
    seen,
    requests: first.scripted.requests.length + second.scripted.requests.length,
  }).toStrictEqual({ seen: ctx.old.seen, requests: 0 });
});

test('it answers a press the old device sends again as before, and does nothing more', async () => {
  const ctx = await setupTest();
  const started = await ctx.start();

  const client = started.connect(ctx.old.token);

  const post = await client.act(
    'conversation.post',
    { text: 'When do the beans want water?' },
    { clientActionID: 'press-beans' },
  );

  const create = await client.act(
    'tasks.create',
    { name: 'Seed count', brief: 'Count the seed packets.', actions: [] },
    { clientActionID: 'press-seeds' },
  );

  const found: unknown = await client.find('conversation.post', 'press-beans');

  // A new message's answer comes after any work that a repeat would have started.
  started.scripted.push({ text: 'Tomorrow too.' });

  await client.act('conversation.post', { text: 'And tomorrow?' }, { clientActionID: 'press-new' });

  await waitFor(() => {
    expect(started.scripted.countLeft()).toBe(0);
  });

  const after = await readOldInstall(client);

  expect({
    post,
    create,
    found,
    requests: started.scripted.requests.length,
    messages: after.conversation.length,
    tasks: after.tasks.length,
  }).toStrictEqual({
    post: ctx.old.answers.post,
    create: ctx.old.answers.create,
    found: ctx.old.answers.post,
    requests: 1,
    messages: ctx.old.seen.conversation.length + 2,
    tasks: 2,
  });
});

test('it runs the check once you approve its old card, with its old tools and your persona, and takes no second answer', async () => {
  const ctx = await setupTest();
  const first = await ctx.start();

  const client = first.connect(ctx.old.token);
  const card = ctx.old.seen.questions.find((question) => question.operation === 'notebook.write');

  invariant(card?.description.kind === 'drawn', 'the old installation left the card of the note');

  const answer = {
    questionID: card.id,
    choice: 'approve',
    seenDescriptionVersion: card.description.version,
  } as const;

  first.scripted.push({ text: 'The note is written.' });

  await client.act('kernel.answer', answer);

  await waitFor(() => {
    expect(first.scripted.countLeft()).toBe(0);
  });

  const again = await client.act('kernel.answer', answer);

  await first.stop();

  const second = await ctx.start();
  const after = await readOldInstall(second.connect(ctx.old.token));

  const [request] = first.scripted.requests;

  expect({
    again,
    tools: request?.tools.map((tool) => tool.name).toSorted(),
    system: request?.system,
    notes: after.notes.map((note) => note.title),
    requests: [first.scripted.requests.length, second.scripted.requests.length],
  }).toStrictEqual({
    again: expect.objectContaining({
      kind: 'done',
      value: expect.objectContaining({ kind: 'closed' }),
    }),
    tools: ctx.old.checkTools,
    system: expect.stringContaining('You are brisk, and you name the bed you mean.'),
    notes: ['Greenhouse'],
    requests: [1, 0],
  });
});
