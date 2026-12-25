import { expect, test } from 'bun:test';
import { defineFeature, done } from '@heynixie/kernel';
import { buildSubjectsService, startTestHost } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createRules } from '../create-rules.ts';
import { buildTestFetch } from '../test-utils/build-test-fetch.ts';
import type { RuleBody } from '../types.ts';
import type { RuledTask, TaskAnswer } from './types.ts';

async function setupTest() {
  const kit = defineFeature<object>()({
    name: 'garden',
    subjects: { bed: { shortIDPrefix: 'bed' } },
    migrations: [],
  });

  const work = kit.operation({
    description: 'Works in the garden.',
    input: z.object({}),
    output: z.null(),
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Work in the garden', fields: [] }),
    apply: () => Promise.resolve(done(null)),
  });

  const garden = kit.feature({ operations: { 'garden.sow': work, 'garden.dig': work } });
  const web = buildTestFetch({ moves: new Map(), contacted: [] });

  const first: RuledTask = {
    name: 'Tidy the beds',
    task: { type: 'tasks.task', id: 'tidy' },
    runType: 'tasks.run',
    actorID: 'assistant',
    startsLater: true,
    operations: ['garden.sow'],
    places: [],
  };

  const tasks = new Map([['tidy', first]]);

  const answers: TaskAnswer['answer'][] = [];

  const rules = createRules({
    maxMandateHours: 24,
    readZone: () => Promise.resolve('UTC'),
    consent: {
      you: 'owner',
      widensAccess: 'ask',
      widenByRule: [],
      alwaysAsk: [],
      neverAsk: [],
      neverStanding: ['web.open'],
      neverNamed: [],
      tapLevels: 'none',
      isPresent: () => false,
      latestWordWins: true,
      questionLimitMs: 60 * 60 * 1000,
    },
    readTask: (_wired, taskID) => Promise.resolve(tasks.get(taskID) ?? null),
    onTaskAnswered: (_wired, answered) => {
      answers.push(answered.answer);

      return Promise.resolve();
    },
  });

  const features = [rules.feature, garden, web] as const;

  const testHost = await startTestHost({
    features,
    services: [buildSubjectsService('tasks', ['task', 'run'])],
    actors: [
      { id: 'owner', label: 'you' },
      { id: 'assistant', label: 'the assistant' },
    ],
    policy: rules.policy,
    onAnswered: rules.recordAnswer,
    startMs: Date.UTC(2031, 2, 3),
  });

  const owner = testHost.host.capability({ id: 'owner', label: 'you' }, [
    'kernel.answer',
    'kernel.questions',
    'rules.change',
    'rules.list',
  ]);

  const runCards = async () => {
    await testHost.runWorker('rules.task-offers');

    const listed = await owner.act('kernel.questions', { state: 'open' });

    invariant(listed.kind === 'done', 'you can list the questions');

    return listed.value;
  };

  const answerSeen = (
    card: Awaited<ReturnType<typeof runCards>>[number] | undefined,
    choice: 'approve' | 'reject',
  ) => {
    invariant(card?.description.kind === 'drawn', 'a card is open');

    return owner.act('kernel.answer', {
      questionID: card.id,
      choice,
      seenDescriptionVersion: card.description.version,
    });
  };

  const answer = async (choice: 'approve' | 'reject') => {
    const [card] = await runCards();

    return answerSeen(card, choice);
  };

  return {
    first,
    tasks,
    answers,
    runCards,
    answer,
    answerSeen,
    offer: (task: RuledTask) => {
      tasks.set('tidy', task);

      return testHost.host.writePorts((wired) => rules.offerTaskRules(wired, task));
    },
    trim: (task: RuledTask) =>
      testHost.host.writePorts((wired) => rules.trimTaskRules(wired, task)),
    writeRule: async (body: RuleBody) => {
      const written = await owner.act('rules.change', { kind: 'write', body });

      invariant(written.kind === 'done', 'you write a rule');
    },
    readRules: async () => {
      const listed = await owner.act('rules.list', {});

      invariant(listed.kind === 'done', 'you can list the rules');

      return listed.value.map((rule) => rule.body);
    },
    passHours: async (hours: number) => {
      testHost.clock.advance(hours * 60 * 60 * 1000);

      await testHost.runWorker('kernel.due');
    },
    openPage: async (url: string, helperID = 'tidy') => {
      const capability = testHost.host.capability(
        { id: 'assistant', label: 'the assistant' },
        ['web.open'],
        {
          cause: [
            { type: 'tasks.task', id: helperID },
            { type: 'tasks.run', id: 'run-1' },
            { type: 'tasks.task', id: 'tidy' },
          ],
        },
      );

      const result = await capability.act('web.open', { url });

      return result.kind;
    },
  };
}

test.each([
  ['approve', 'yes'],
  ['reject', 'no'],
] as const)('it tells the task of the answer when you %s its card', async (choice, told) => {
  const ctx = await setupTest();

  await ctx.offer(ctx.first);
  await ctx.answer(choice);

  expect({ told: ctx.answers, cards: await ctx.runCards() }).toStrictEqual({
    told: [told],
    cards: [],
  });
});

test('it tells the task that no card was needed when your rules allow all of it by then', async () => {
  const ctx = await setupTest();

  await ctx.offer(ctx.first);
  await ctx.writeRule({ name: 'sowing', ruling: 'allow', effects: ['garden.sow'] });

  expect({ cards: await ctx.runCards(), told: ctx.answers }).toStrictEqual({
    cards: [],
    told: ['not-needed'],
  });
});

test('it tells the task no when a rule of yours refuses the card', async () => {
  const ctx = await setupTest();

  await ctx.writeRule({ name: 'no cards', ruling: 'deny', effects: ['rules.grant-task'] });
  await ctx.offer(ctx.first);

  expect({ cards: await ctx.runCards(), told: ctx.answers }).toStrictEqual({
    cards: [],
    told: ['no'],
  });
});

test('it opens the card again once it lapses, and tells the task nothing until you answer', async () => {
  const ctx = await setupTest();

  await ctx.offer(ctx.first);

  const [before] = await ctx.runCards();

  await ctx.passHours(2);

  const [after, ...others] = await ctx.runCards();

  const waiting = [...ctx.answers];

  await ctx.answer('approve');

  expect({ isNew: after?.id !== before?.id, others, waiting, told: ctx.answers }).toStrictEqual({
    isNew: true,
    others: [],
    waiting: [],
    told: ['yes'],
  });
});

test('it asks about a change that gives a task more, though no rule changes', async () => {
  const ctx = await setupTest();

  await ctx.writeRule({ name: 'all', ruling: 'allow', effects: ['garden.*'] });

  await ctx.offer({
    ...ctx.first,
    agreed: { operations: ['garden.sow'], places: [] },
    settings: [{ label: 'Turns', before: ['40'], after: ['60'] }],
  });

  const [card] = await ctx.runCards();

  invariant(card?.description.kind === 'drawn', 'a card is open');

  await ctx.answer('approve');

  expect({ drawn: card.description.value, told: ctx.answers }).toStrictEqual({
    drawn: {
      sentence: 'Give the task "Tidy the beds" more than you agreed to',
      fields: [
        { label: 'Tools', value: 'garden.sow' },
        { label: 'Turns', value: 'from 40 to 60' },
        { label: 'Asks you first', value: 'Before it reaches any place outside nixie' },
      ],
    },
    told: ['yes'],
  });
});

test('it keeps the rules of your earlier yes when you say no to a change', async () => {
  const ctx = await setupTest();

  await ctx.offer(ctx.first);
  await ctx.answer('approve');

  const agreed = await ctx.readRules();

  await ctx.offer({
    ...ctx.first,
    operations: ['garden.sow', 'garden.dig'],
    agreed: { operations: ['garden.sow'], places: [] },
  });

  await ctx.answer('reject');

  expect({ rules: await ctx.readRules(), told: ctx.answers }).toStrictEqual({
    rules: agreed,
    told: ['yes', 'no'],
  });
});

test('it asks about a later change after you said no to one before it', async () => {
  const ctx = await setupTest();

  await ctx.offer(ctx.first);
  await ctx.answer('reject');
  await ctx.offer({ ...ctx.first, operations: ['garden.sow', 'garden.dig'] });
  await ctx.answer('approve');

  expect(ctx.answers).toStrictEqual(['no', 'yes']);
});

test('it writes nothing for a yes to a card whose task got a higher limit since', async () => {
  const ctx = await setupTest();

  await ctx.offer(ctx.first);
  await ctx.runCards();

  ctx.tasks.set('tidy', {
    ...ctx.first,
    settings: [{ label: 'Turns', before: null, after: ['900'] }],
  });

  const [card] = await ctx.runCards();

  ctx.tasks.set('tidy', {
    ...ctx.first,
    settings: [{ label: 'Turns', before: null, after: ['9000'] }],
  });

  const answered = await ctx.answerSeen(card, 'approve');

  expect({
    answered,
    rules: await ctx.readRules(),
    told: ctx.answers,
  }).toStrictEqual({
    answered: expect.objectContaining({ value: expect.objectContaining({ kind: 'stale' }) }),
    rules: [],
    told: [],
  });
});

test('it lets a task do at a listed site what no standing rule covers', async () => {
  const ctx = await setupTest();

  await ctx.offer({ ...ctx.first, operations: ['web.open'], places: ['host seeds.test'] });
  await ctx.answer('approve');

  const listed = await ctx.openPage('https://seeds.test/beds');
  const other = await ctx.openPage('https://slate.test/beds');

  expect({ listed, other }).toStrictEqual({ listed: 'done', other: 'asked' });
});

test('it takes a site that the task lost out of its rules, and keeps the other', async () => {
  const ctx = await setupTest();

  const task = {
    ...ctx.first,
    operations: ['web.open'],
    places: ['host seeds.test', 'host slate.test'],
  };

  await ctx.offer(task);
  await ctx.answer('approve');
  await ctx.trim({ ...task, places: ['host slate.test'] });

  const lost = await ctx.openPage('https://seeds.test/beds');
  const kept = await ctx.openPage('https://slate.test/beds');

  expect({ lost, kept }).toStrictEqual({ lost: 'asked', kept: 'done' });
});

test('it covers a task that the task started, at the places of your yes alone', async () => {
  const ctx = await setupTest();

  await ctx.offer({ ...ctx.first, operations: ['web.open'], places: ['host seeds.test'] });
  await ctx.answer('approve');

  const listed = await ctx.openPage('https://seeds.test/beds', 'helper');
  const other = await ctx.openPage('https://slate.test/beds', 'helper');

  expect({ listed, other }).toStrictEqual({ listed: 'done', other: 'asked' });
});

test('it gives the task each tool of a later yes under a rule of yours that asks', async () => {
  const ctx = await setupTest();

  await ctx.writeRule({ name: 'ask in runs', ruling: 'ask', cause: ['tasks.run'] });
  await ctx.offer({ ...ctx.first, operations: ['garden.sow'] });
  await ctx.answer('approve');

  await ctx.offer({
    ...ctx.first,
    operations: ['garden.sow', 'web.open'],
    places: ['host seeds.test'],
    agreed: { operations: ['garden.sow'], places: [] },
  });

  await ctx.answer('approve');

  const listed = await ctx.openPage('https://seeds.test/beds');
  const other = await ctx.openPage('https://slate.test/beds');

  expect({ listed, other }).toStrictEqual({ listed: 'done', other: 'asked' });
});
