import { expect, test } from 'bun:test';
import { defineFeature, done } from '@heynixie/kernel';
import { buildSubjectsService, startTestHost } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createRules } from '../create-rules.ts';
import { buildTestFetch } from '../test-utils/build-test-fetch.ts';
import type { RuleBody } from '../types.ts';
import type { RuledTask } from './types.ts';

async function setupTest() {
  const kit = defineFeature<object>()({
    name: 'garden',
    subjects: { bed: { shortIDPrefix: 'bed' } },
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

  // The tasks that have not ended, each with what it was given by name.
  const open = new Map([
    ['tidy', ['garden.sow']],
    ['other', ['garden.sow']],
    ['prices', ['web.open']],
    ['errand', ['garden.sow']],
    ['anything', []],
  ]);

  const once = new Set(['errand']);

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
      neverNamed: [],
      tapLevels: 'none',
      isPresent: () => false,
      latestWordWins: true,
      questionLimitMs: 60_000,
    },
    readTask: (_wired, taskID): Promise<RuledTask | null> => {
      const operations = open.get(taskID);

      const task = {
        name: `The ${taskID} task`,
        task: { type: 'tasks.task', id: taskID },
        runType: 'tasks.run',
        actorID: 'assistant',
        runsAgain: !once.has(taskID),
      };

      const found = operations === undefined ? null : { ...task, operations };

      return Promise.resolve(found);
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
    'rules.take-back-task',
  ]);

  const assistant = testHost.host.capability({ id: 'assistant', label: 'the assistant' }, [
    'rules.change',
    'rules.grant-task',
  ]);

  const readCards = async () => {
    const listed = await owner.act('kernel.questions', { state: 'open' });

    invariant(listed.kind === 'done', 'you can list the questions');

    return listed.value;
  };

  return {
    open,
    grant: (taskID: string) => assistant.actByName('rules.grant-task', { taskID }),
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
    undo: (grantActionID: string) => owner.actByName('rules.take-back-task', { grantActionID }),
    takeBack: (taskID: string) =>
      testHost.host.writePorts((wired) =>
        rules.takeBackTask(wired, { type: 'tasks.task', id: taskID }),
      ),
    workIn: async (taskID: string, operation: 'garden.sow' | 'garden.dig') => {
      const capability = testHost.host.capability(
        { id: 'assistant', label: 'the assistant' },
        ['garden.sow', 'garden.dig'],
        {
          cause: [
            { type: 'tasks.task', id: taskID },
            { type: 'tasks.run', id: 'run-1' },
          ],
        },
      );

      const result = await capability.act(operation, { bed: 'north' });

      return result.kind;
    },
    openPageIn: async (taskID: string, url: string) => {
      const capability = testHost.host.capability(
        { id: 'assistant', label: 'the assistant' },
        ['web.open'],
        {
          cause: [
            { type: 'tasks.task', id: taskID },
            { type: 'tasks.run', id: 'run-1' },
          ],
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

  const granted = await ctx.grant('tidy');

  expect(granted.kind).toBe('asked');
});

test("it shows every change in full, an exception on the user's own rule included", async () => {
  const ctx = await setupTest();

  await ctx.writeRule({ name: 'ask in runs', ruling: 'ask', cause: ['tasks.run'] });
  await ctx.grant('tidy');

  const [card] = await ctx.readCards();

  invariant(card?.description.kind === 'drawn', 'a card is open');

  expect(card.description.value).toStrictEqual({
    sentence: 'Let the task "The tidy task" run without asking',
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
  await ctx.grant('tidy');

  const [card] = await ctx.readCards();

  await ctx.approve(card);

  const own = await ctx.workIn('tidy', 'garden.sow');
  const otherTool = await ctx.workIn('tidy', 'garden.dig');
  const otherTask = await ctx.workIn('other', 'garden.sow');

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
  await ctx.grant('prices');

  const [card] = await ctx.readCards();

  await ctx.approve(card);

  const opened = await ctx.openPageIn('prices', 'https://seeds.test/prices');

  expect(opened).toBe('asked');
});

test('it still refuses what a rule of yours denies', async () => {
  const ctx = await setupTest();

  await ctx.writeRule({ name: 'no sowing', ruling: 'deny', effects: ['garden.sow'] });
  await ctx.grant('tidy');

  const [card] = await ctx.readCards();

  await ctx.approve(card);

  const sown = await ctx.workIn('tidy', 'garden.sow');

  expect(sown).toBe('denied');
});

test('it writes nothing, and says the card changed, when a rule changed after you saw it', async () => {
  const ctx = await setupTest();
  const rule = await ctx.writeRule({ name: 'ask', ruling: 'ask', cause: ['tasks.run'] });

  await ctx.grant('tidy');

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
  await ctx.grant('tidy');

  const cards = await ctx.readCards();

  expect(cards.map((card) => card.operation).toSorted()).toStrictEqual([
    'rules.change',
    'rules.grant-task',
  ]);
});

test('it takes back what the card added, and nothing else, once the task ends', async () => {
  const ctx = await setupTest();
  const rule = await ctx.writeRule({ name: 'ask', ruling: 'ask', cause: ['tasks.run'] });

  await ctx.grant('tidy');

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

  await ctx.takeBack('tidy');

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

  await ctx.grant('tidy');

  const [card] = await ctx.readCards();

  await ctx.approve(card);

  const [added] = await ctx.readRules();

  invariant(added !== undefined, 'the card added a rule');

  await ctx.editRule(added.rule, 1, { name: 'sowing', ruling: 'allow', effects: ['garden.sow'] });
  await ctx.takeBack('tidy');

  const left = await ctx.readRules();

  expect(left.map((one) => one.body?.name)).toStrictEqual(['sowing']);
});

test('it undoes one card of a task, and leaves the rule that another card gave it', async () => {
  const ctx = await setupTest();
  const first = await ctx.grant('tidy');
  const [firstCard] = await ctx.readCards();

  await ctx.approve(firstCard);

  ctx.open.set('tidy', ['garden.sow', 'garden.dig']);

  await ctx.grant('tidy');

  const [secondCard] = await ctx.readCards();

  await ctx.approve(secondCard);

  const [sowing] = await ctx
    .readRules()
    .then((rules) => rules.filter((rule) => rule.body?.effects?.includes('garden.sow') === true));

  invariant(first.kind === 'asked', `the grant ended ${first.kind}`);

  const undone = await ctx.undo(first.actionID);
  const left = await ctx.readRules();

  expect({ undone, left: left.map((rule) => rule.body?.effects) }).toMatchObject({
    undone: { kind: 'done', value: { takenBack: [sowing?.rule], left: [] } },
    left: [['garden.dig']],
  });
});

test('it names a rule that you changed since the card, and leaves it', async () => {
  const ctx = await setupTest();
  const granted = await ctx.grant('tidy');
  const [card] = await ctx.readCards();

  await ctx.approve(card);

  const [added] = await ctx.readRules();

  invariant(added !== undefined && granted.kind === 'asked', 'the card added a rule');

  await ctx.editRule(added.rule, 1, { name: 'sowing', ruling: 'allow', effects: ['garden.sow'] });

  const undone = await ctx.undo(granted.actionID);

  expect(undone).toMatchObject({
    kind: 'done',
    value: { takenBack: [], left: [added.rule] },
  });
});

test('it keeps asking about the task under your own rule once you undo its card', async () => {
  const ctx = await setupTest();
  const rule = await ctx.writeRule({ name: 'ask', ruling: 'ask', cause: ['tasks.run'] });
  const granted = await ctx.grant('tidy');
  const [card] = await ctx.readCards();

  await ctx.approve(card);

  invariant(granted.kind === 'asked', `the grant ended ${granted.kind}`);

  const before = await ctx.workIn('tidy', 'garden.sow');
  const undone = await ctx.undo(granted.actionID);
  const after = await ctx.workIn('tidy', 'garden.sow');

  expect({ before, undone, after }).toMatchObject({
    before: 'done',
    undone: { kind: 'done', value: { takenBack: expect.arrayContaining([rule]), left: [] } },
    after: 'asked',
  });
});

test('it refuses to undo an action that gave no task its rules', async () => {
  const ctx = await setupTest();
  const undone = await ctx.undo('no-such-action');

  expect(undone).toMatchObject({ kind: 'refused', refusal: { code: 'missing' } });
});

test('it opens no card for a task that has ended', async () => {
  const ctx = await setupTest();

  ctx.open.delete('tidy');

  const granted = await ctx.grant('tidy');

  expect(granted).toMatchObject({ kind: 'refused', refusal: { code: 'missing' } });
});

test('it opens no card when the rules already let the task run', async () => {
  const ctx = await setupTest();

  await ctx.writeRule({ name: 'sowing', ruling: 'allow', effects: ['garden.sow'] });

  const granted = await ctx.grant('tidy');

  expect(granted).toMatchObject({ kind: 'refused', refusal: { code: 'nothing_to_change' } });
});

test('it opens no card for a task that runs only once', async () => {
  const ctx = await setupTest();
  const granted = await ctx.grant('errand');

  expect({ granted, cards: await ctx.readCards() }).toStrictEqual({
    granted: expect.objectContaining({
      kind: 'refused',
      sentence:
        'That task runs only once, so there is no rule to offer. The rules decide each action it takes.',
    }),
    cards: [],
  });
});

test('it opens no card for a task that was given no tool by name', async () => {
  const ctx = await setupTest();
  const granted = await ctx.grant('anything');

  expect({ granted, cards: await ctx.readCards() }).toStrictEqual({
    granted: expect.objectContaining({
      kind: 'refused',
      sentence:
        'No tool was named for that task that it can use now, so there is no rule to offer. The rules decide each action it takes.',
    }),
    cards: [],
  });
});
