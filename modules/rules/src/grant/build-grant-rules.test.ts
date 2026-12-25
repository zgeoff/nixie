import { expect, expectTypeOf, test } from 'bun:test';
import { defineFeature, done } from '@heynixie/kernel';
import type { SubjectRef } from '@heynixie/kernel';
import { buildSubjectsService, startTestHost } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createRules } from '../create-rules.ts';
import type { RulesOptions } from '../create-rules.ts';
import { buildTestFetch } from '../test-utils/build-test-fetch.ts';
import type { RuleBody } from '../types.ts';
import type { Grant } from './types.ts';

async function setupTest() {
  const kit = defineFeature<object>()({
    name: 'garden',
    subjects: {
      bed: { shortIDPrefix: 'bed', forget: 'plain' },
      visit: { shortIDPrefix: 'vis', forget: 'plain' },
    },
    migrations: [],
  });

  const work = {
    description: 'Works in the garden.',
    input: z.object({ bed: z.string() }),
    output: z.object({ ok: z.boolean() }),
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Work in the garden', fields: [] }),
    apply: () => Promise.resolve(done({ ok: true })),
  };

  const garden = kit.feature({
    operations: { 'garden.sow': kit.operation(work), 'garden.dig': kit.operation(work) },
  });

  const web = buildTestFetch({ moves: new Map(), contacted: [] });

  // What each open subject was given by name.
  const open = new Map([
    ['tasks.task tidy', ['garden.sow']],
    ['tasks.task other', ['garden.sow']],
    ['tasks.task prices', ['web.open']],
    ['tasks.task errand', ['garden.sow']],
    ['tasks.task anything', []],
    ['garden.bed north', ['garden.sow']],
    ['garden.bed tidy', ['garden.sow']],
  ]);

  const once = new Set(['errand']);

  const runTypes = new Map([
    ['tasks.task', 'tasks.run'],
    ['garden.bed', 'garden.visit'],
  ]);

  const readRunType = (subject: SubjectRef) => {
    const runType = runTypes.get(subject.type);

    invariant(runType !== undefined, 'the subject has runs');

    return runType;
  };

  const rules = createRules({
    maxMandateHours: 24,
    readZone: () => Promise.resolve('UTC'),
    consent: {
      you: 'owner',
      widensAccess: 'ask',
      widenByRule: [],
      alwaysAsk: [],
      neverAsk: [],
      neverStanding: [],
      leftOutOfOfferedRules: [],
      tapLevels: 'none',
      isPresent: () => false,
      latestWordWins: true,
      questionLimitMs: 60_000,
    },
    grants: {
      read: (_wired, subject): Promise<Grant | null> => {
        const operations = open.get(`${subject.type} ${subject.id}`);

        const found =
          operations === undefined
            ? null
            : {
                name: `the ${subject.id} work`,
                runType: readRunType(subject),
                actorID: 'assistant',
                runsAgain: !once.has(subject.id),
                operations,
              };

        return Promise.resolve(found);
      },
    },
  });

  const features = [rules.feature, garden, web] as const;
  const services = [buildSubjectsService('tasks', ['task', 'run'])];

  const testHost = await startTestHost({
    features,
    services,
    actors: [
      { id: 'owner', label: 'you' },
      { id: 'assistant', label: 'the assistant' },
    ],
    policy: rules.policy,
    startMs: Date.UTC(2031, 2, 3),
  });

  const owner = testHost.host.capability({ id: 'owner', label: 'you' }, [
    'kernel.answer',
    'kernel.questions',
    'rules.change',
    'rules.list',
  ]);

  const assistant = testHost.host.capability({ id: 'assistant', label: 'the assistant' }, [
    'rules.change',
    'rules.grant',
  ]);

  const readCards = async () => {
    const listed = await owner.act('kernel.questions', { state: 'open' });

    invariant(listed.kind === 'done', 'you can list the questions');

    return listed.value;
  };

  return {
    open,
    grant: (subject: SubjectRef) => assistant.actByName('rules.grant', { subject }),
    proposeRule: (body: RuleBody) => assistant.act('rules.change', { kind: 'write', body }),
    writeRule: async (body: RuleBody) => {
      const written = await owner.act('rules.change', { kind: 'write', body });

      invariant(written.kind === 'done', 'you write a rule');

      return written.value.rule;
    },
    editRule: (rule: string, base: number, body: RuleBody) =>
      owner.act('rules.change', { kind: 'edit', rule, base, body }),
    readRules: async () => {
      const listed = await owner.act('rules.list', {});

      invariant(listed.kind === 'done', 'you can list the rules');

      return listed.value;
    },
    readCards,

    // Approves the card as it was drawn when the caller read it.
    approve: (card: Awaited<ReturnType<typeof readCards>>[number] | undefined) => {
      invariant(card?.description.kind === 'drawn', 'a card is open');

      return owner.act('kernel.answer', {
        questionID: card.id,
        choice: 'approve',
        seenDescriptionVersion: card.description.version,
      });
    },
    takeBack: (subject: SubjectRef) =>
      testHost.host.writePorts((wired) => rules.takeBackGrant(wired, subject)),
    workIn: async (subject: SubjectRef, operation: 'garden.sow' | 'garden.dig') => {
      const capability = testHost.host.capability(
        { id: 'assistant', label: 'the assistant' },
        ['garden.sow', 'garden.dig'],
        {
          cause: [subject, { type: readRunType(subject), id: 'run-1' }],
        },
      );

      const result = await capability.act(operation, { bed: 'north' });

      return result.kind;
    },
    openPageIn: async (subject: SubjectRef, url: string) => {
      const capability = testHost.host.capability(
        { id: 'assistant', label: 'the assistant' },
        ['web.open'],
        {
          cause: [subject, { type: readRunType(subject), id: 'run-1' }],
        },
      );

      const result = await capability.act('web.open', { url });

      return result.kind;
    },
  };
}

test("it asks for the assistant's call whatever the rules allow", async () => {
  const ctx = await setupTest();

  await ctx.writeRule({ name: 'all rules', ruling: 'allow', effects: ['rules.*'] });

  const granted = await ctx.grant({ type: 'tasks.task', id: 'tidy' });

  expect(granted.kind).toBe('asked');
});

test("it shows every change in full, an exception on the user's own rule included", async () => {
  const ctx = await setupTest();

  await ctx.writeRule({ name: 'ask in runs', ruling: 'ask', cause: ['tasks.run'] });
  await ctx.grant({ type: 'tasks.task', id: 'tidy' });

  const [card] = await ctx.readCards();

  invariant(card?.description.kind === 'drawn', 'a card is open');

  expect(card.description.value).toStrictEqual({
    sentence: 'Let the tidy work run without asking',
    fields: [
      { label: 'Tools', value: 'garden.sow' },
      {
        label: 'Change 1',
        value:
          'Change your rule "ask in runs" from: Ask before any action when its cause is a tasks.run. To: Ask before any action when its cause is a tasks.run, except when every effect it has is garden.sow, it reaches no place outside nixie, its cause is a tasks.run and its cause is this task.',
      },
      {
        label: 'Change 2',
        value:
          'Add the rule "tools of this task": Allow garden.sow when it reaches no place outside nixie, its cause is a tasks.run and its cause is this task.',
      },
    ],
  });
});

test('it lets only that task use only its own tools once you say yes', async () => {
  const ctx = await setupTest();

  await ctx.writeRule({ name: 'digging', ruling: 'allow', effects: ['garden.dig'] });
  await ctx.writeRule({ name: 'ask in runs', ruling: 'ask', cause: ['tasks.run'] });
  await ctx.grant({ type: 'tasks.task', id: 'tidy' });

  const [card] = await ctx.readCards();

  await ctx.approve(card);

  const own = await ctx.workIn({ type: 'tasks.task', id: 'tidy' }, 'garden.sow');
  const otherTool = await ctx.workIn({ type: 'tasks.task', id: 'tidy' }, 'garden.dig');
  const otherTask = await ctx.workIn({ type: 'tasks.task', id: 'other' }, 'garden.sow');

  expect({ own, otherTool, otherTask }).toStrictEqual({
    own: 'done',
    otherTool: 'asked',
    otherTask: 'asked',
  });
});

test('it still asks before the task reaches a place outside nixie that another rule allows', async () => {
  const ctx = await setupTest();

  await ctx.writeRule({ name: 'pages', ruling: 'allow', effects: ['web.open'] });
  await ctx.writeRule({ name: 'ask in runs', ruling: 'ask', cause: ['tasks.run'] });
  await ctx.grant({ type: 'tasks.task', id: 'prices' });

  const [card] = await ctx.readCards();

  await ctx.approve(card);

  const opened = await ctx.openPageIn(
    { type: 'tasks.task', id: 'prices' },
    'https://seeds.test/prices',
  );

  expect(opened).toBe('asked');
});

test('it still refuses what a rule of yours denies', async () => {
  const ctx = await setupTest();

  await ctx.writeRule({ name: 'no sowing', ruling: 'deny', effects: ['garden.sow'] });
  await ctx.grant({ type: 'tasks.task', id: 'tidy' });

  const [card] = await ctx.readCards();

  await ctx.approve(card);

  const sown = await ctx.workIn({ type: 'tasks.task', id: 'tidy' }, 'garden.sow');

  expect(sown).toBe('denied');
});

test('it writes nothing, and says the card changed, when a rule changed after you saw it', async () => {
  const ctx = await setupTest();
  const rule = await ctx.writeRule({ name: 'ask', ruling: 'ask', cause: ['tasks.run'] });

  await ctx.grant({ type: 'tasks.task', id: 'tidy' });

  const [card] = await ctx.readCards();

  await ctx.editRule(rule, 1, { name: 'ask', ruling: 'ask', cause: ['tasks.run'], actors: ['*'] });

  const before = await ctx.readRules();
  const answered = await ctx.approve(card);
  const after = await ctx.readRules();

  invariant(answered.kind === 'done', 'the answer was heard');

  expect({ answered: answered.value.kind, after }).toStrictEqual({
    answered: 'stale',
    after: before,
  });
});

test('it leaves another card of the assistant open', async () => {
  const ctx = await setupTest();

  await ctx.proposeRule({ name: 'digging', ruling: 'allow', effects: ['garden.dig'] });
  await ctx.grant({ type: 'tasks.task', id: 'tidy' });

  const cards = await ctx.readCards();

  expect(cards.map((card) => card.operation).toSorted()).toStrictEqual([
    'rules.change',
    'rules.grant',
  ]);
});

test('it takes back what the card added, and nothing else, once the task ends', async () => {
  const ctx = await setupTest();
  const rule = await ctx.writeRule({ name: 'ask', ruling: 'ask', cause: ['tasks.run'] });

  await ctx.grant({ type: 'tasks.task', id: 'tidy' });

  const [card] = await ctx.readCards();

  await ctx.approve(card);

  const granted = await ctx.readRules();

  const except = granted.find((one) => one.rule === rule)?.body?.except ?? [];

  await ctx.editRule(rule, 2, {
    name: 'ask in each run',
    ruling: 'ask',
    cause: ['tasks.run'],
    except: [...except, { effects: ['garden.dig'] }],
  });

  await ctx.takeBack({ type: 'tasks.task', id: 'tidy' });

  const left = await ctx.readRules();

  expect(left.map((one) => one.body)).toStrictEqual([
    {
      name: 'ask in each run',
      ruling: 'ask',
      cause: ['tasks.run'],
      except: [{ effects: ['garden.dig'] }],
    },
  ]);
});

test('it leaves an added rule that you changed since', async () => {
  const ctx = await setupTest();

  await ctx.grant({ type: 'tasks.task', id: 'tidy' });

  const [card] = await ctx.readCards();

  await ctx.approve(card);

  const [added] = await ctx.readRules();

  invariant(added !== undefined, 'the card added a rule');

  await ctx.editRule(added.rule, 1, { name: 'sowing', ruling: 'allow', effects: ['garden.sow'] });
  await ctx.takeBack({ type: 'tasks.task', id: 'tidy' });

  const left = await ctx.readRules();

  expect(left.map((one) => one.body?.name)).toStrictEqual(['sowing']);
});

test('it lets the runs of a subject that is no task work after one yes, until they are taken back', async () => {
  const ctx = await setupTest();

  const bed = { type: 'garden.bed', id: 'north' };

  await ctx.writeRule({ name: 'ask in visits', ruling: 'ask', cause: ['garden.visit'] });
  await ctx.grant(bed);

  const [card] = await ctx.readCards();

  await ctx.approve(card);

  const granted = await ctx.workIn(bed, 'garden.sow');
  const otherBed = await ctx.workIn({ type: 'garden.bed', id: 'tidy' }, 'garden.sow');

  await ctx.takeBack(bed);

  const takenBack = await ctx.workIn(bed, 'garden.sow');

  expect({ description: card?.description, granted, otherBed, takenBack }).toStrictEqual({
    description: expect.objectContaining({
      value: {
        sentence: 'Let the north work run without asking',
        fields: [
          { label: 'Tools', value: 'garden.sow' },
          {
            label: 'Change 1',
            value:
              'Change your rule "ask in visits" from: Ask before any action when its cause is a garden.visit. To: Ask before any action when its cause is a garden.visit, except when every effect it has is garden.sow, it reaches no place outside nixie, its cause is a garden.visit and its cause is this bed.',
          },
          {
            label: 'Change 2',
            value:
              'Add the rule "tools of this bed": Allow garden.sow when it reaches no place outside nixie, its cause is a garden.visit and its cause is this bed.',
          },
        ],
      },
    }),
    granted: 'done',
    otherBed: 'asked',
    takenBack: 'asked',
  });
});

test('it keeps the grants of two subjects of different types apart when they share an ID', async () => {
  const ctx = await setupTest();

  const task = { type: 'tasks.task', id: 'tidy' };
  const bed = { type: 'garden.bed', id: 'tidy' };

  await ctx.grant(bed);

  const [card] = await ctx.readCards();

  await ctx.grant(task);
  await ctx.approve(card);

  const cards = await ctx.readCards();
  const inTask = await ctx.workIn(task, 'garden.sow');

  await ctx.takeBack(task);

  const inBed = await ctx.workIn(bed, 'garden.sow');

  expect({ cards: cards.map((one) => one.operation), inTask, inBed }).toStrictEqual({
    cards: ['rules.grant'],
    inTask: 'asked',
    inBed: 'done',
  });
});

test('#createRules takes no options that leave out how grants are read', () => {
  expectTypeOf<Omit<RulesOptions, 'grants'>>().not.toExtend<RulesOptions>();
  expectTypeOf<null>().toExtend<RulesOptions['grants']>();
});

test('it opens no card for a task that has ended', async () => {
  const ctx = await setupTest();

  ctx.open.delete('tasks.task tidy');

  const granted = await ctx.grant({ type: 'tasks.task', id: 'tidy' });

  expect(granted).toMatchObject({ kind: 'refused', refusal: { code: 'missing' } });
});

test('it opens no card when the rules already let the task run', async () => {
  const ctx = await setupTest();

  await ctx.writeRule({ name: 'sowing', ruling: 'allow', effects: ['garden.sow'] });

  const granted = await ctx.grant({ type: 'tasks.task', id: 'tidy' });

  expect(granted).toMatchObject({ kind: 'refused', refusal: { code: 'nothing_to_change' } });
});

test('it opens no card for a task that runs only once', async () => {
  const ctx = await setupTest();
  const granted = await ctx.grant({ type: 'tasks.task', id: 'errand' });

  expect({ granted, cards: await ctx.readCards() }).toStrictEqual({
    granted: expect.objectContaining({
      kind: 'refused',
      sentence:
        'That work runs only once, so there is no rule to offer. The rules decide each action it takes.',
    }),
    cards: [],
  });
});

test('it opens no card for a task that was given no tool by name', async () => {
  const ctx = await setupTest();
  const granted = await ctx.grant({ type: 'tasks.task', id: 'anything' });

  expect({ granted, cards: await ctx.readCards() }).toStrictEqual({
    granted: expect.objectContaining({
      kind: 'refused',
      sentence:
        'No tool was named for that work that it can use now, so there is no rule to offer. The rules decide each action it takes.',
    }),
    cards: [],
  });
});
