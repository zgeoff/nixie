import { expect, test } from 'bun:test';
import { defineFeature, done } from '@heynixie/kernel';
import { buildSubjectsService, startTestHost } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createRules } from '../create-rules.ts';
import { buildStubKeeper } from '../test-utils/build-stub-keeper.ts';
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

  const recipient = z.object({ to: z.string() });

  const writeTo = kit.operation({
    ...work,
    input: recipient,
    output: z.null(),
    impact: (input) => ({
      changesData: true,
      undoable: false,
      destinations: input.to === '' ? [] : [{ kind: 'address', id: input.to }],
      contacts: ['https://api.post.example'],
      widensAccess: false,
    }),
    apply: (tx, input) => (input.to === '' ? done(null) : tx.send({ to: input.to })),
    send: {
      intent: recipient,
      retry: { kind: 'repeatable' },
      waitMs: 5000,
      attempt: () => Promise.resolve(null),
      record: () => Promise.resolve(done(null)),
    },
  });

  const garden = kit.feature({
    operations: {
      'garden.sow': kit.operation(work),
      'garden.dig': kit.operation(work),
      'garden.write-to': writeTo,
    },
  });

  const web = buildTestFetch({ moves: new Map(), contacted: [] });

  // The tasks that have not ended, each with what it was given by name.
  const open = new Map([
    ['tidy', ['garden.sow']],
    ['other', ['garden.sow']],
    ['prices', ['web.open']],
    ['errand', ['garden.sow']],
    ['anything', []],
    ['letters', ['garden.write-to', 'web.open']],
  ]);

  const places = new Map([['letters', ['address sam@shop.example', 'host seeds.test']]]);
  const once = new Set(['errand']);

  const readTask = (taskID: string): RuledTask | null => {
    const operations = open.get(taskID);

    return operations === undefined
      ? null
      : {
          name: `The ${taskID} task`,
          task: { type: 'tasks.task', id: taskID },
          runType: 'tasks.run',
          actorID: 'assistant',
          startsLater: !once.has(taskID),
          operations,
          places: places.get(taskID) ?? [],
        };
  };

  const rules = createRules({
    maxMandateHours: 24,
    placeLists: { '@blocked': buildStubKeeper(new Map([['kim@shop.example', 0]])) },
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
    readTask: (_wired, taskID) => Promise.resolve(readTask(taskID)),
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
    reject: (card: Awaited<ReturnType<typeof readCards>>[number] | undefined) => {
      invariant(card?.description.kind === 'drawn', 'a card is open');

      return owner.act('kernel.answer', {
        questionID: card.id,
        choice: 'reject',
        seenDescriptionVersion: card.description.version,
      });
    },
    undo: (grantActionID: string) => owner.actByName('rules.take-back-task', { grantActionID }),
    places,
    offer: (taskID: string) => {
      const task = readTask(taskID);

      invariant(task !== null, 'the task is open');

      return testHost.host.writePorts((wired) => rules.offerTaskRules(wired, task));
    },
    openCards: async () => {
      await testHost.runWorker('rules.task-offers');

      return readCards();
    },
    writeTo: async (taskID: string, to: string) => {
      const capability = testHost.host.capability(
        { id: 'assistant', label: 'the assistant' },
        ['garden.write-to'],
        {
          cause: [
            { type: 'tasks.task', id: taskID },
            { type: 'tasks.run', id: 'run-1' },
          ],
        },
      );

      const result = await capability.act('garden.write-to', { to });

      return result.kind;
    },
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
          'Change your rule "ask in runs" from: Ask before any action when its cause is a tasks.run. To: Ask before any action when its cause is a tasks.run, except when every effect it has is garden.sow, it widens no access, it reaches no place outside nixie, its cause is a tasks.run and its cause is this task.',
      },
      {
        label: 'Change 2',
        value:
          'Add the rule "tools of this task": Allow garden.sow when it widens no access, it reaches no place outside nixie, its cause is a tasks.run and its cause is this task.',
      },
      { label: 'Asks you first', value: 'Before it reaches any place outside nixie' },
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

test('it writes nothing when the task got one more place after you saw its card', async () => {
  const ctx = await setupTest();

  await ctx.grant('letters');

  const [card] = await ctx.readCards();

  ctx.places.set('letters', [...(ctx.places.get('letters') ?? []), 'address kim@shop.example']);

  const answered = await ctx.approve(card);
  const rules = await ctx.readRules();

  invariant(answered.kind === 'done', 'the answer was heard');

  expect({ answered: answered.value.kind, rules }).toStrictEqual({ answered: 'stale', rules: [] });
});

test('it says once which places your rules refuse, and names no tool for them', async () => {
  const ctx = await setupTest();

  ctx.places.set('letters', [
    'address sam@shop.example',
    'address kim@shop.example',
    'host seeds.test',
  ]);

  await ctx.writeRule({
    name: 'blocked',
    ruling: 'deny',
    impact: { destinations: [{ kind: 'address', in: ['@blocked', 'ines@shop.example'] }] },
  });

  await ctx.writeRule({
    name: 'no sites',
    ruling: 'deny',
    impact: { destinations: [{ kind: 'host' }, { kind: 'origin' }] },
  });

  const offered = await ctx.offer('letters');
  const [card] = await ctx.openCards();

  invariant(card?.description.kind === 'drawn', 'a card is open');

  const labels = new Set(['May still ask', 'Your rules still refuse', 'Places your rules refuse']);

  const fields = card.description.value.fields.filter((field) => labels.has(field.label));

  expect({ offered, fields }).toMatchObject({
    offered: { mayStillAsk: [], refusedPlaces: ['every site', 'address kim@shop.example'] },
    fields: [{ label: 'Places your rules refuse', value: 'every site, address kim@shop.example' }],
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

test('it takes back the exception you left as it was, and names the rule for the one you changed', async () => {
  const ctx = await setupTest();
  const rule = await ctx.writeRule({ name: 'ask', ruling: 'ask', cause: ['tasks.run'] });
  const granted = await ctx.grant('letters');
  const [card] = await ctx.readCards();

  await ctx.approve(card);

  const rules = await ctx.readRules();

  const body = rules.find((one) => one.rule === rule)?.body;

  invariant(body?.except !== undefined && granted.kind === 'asked', 'the card added exceptions');

  const [inside, ...others] = body.except;

  await ctx.editRule(rule, 2, {
    ...body,
    except: [{ ...inside, effects: ['garden.write-to'] }, ...others],
  });

  const undone = await ctx.undo(granted.actionID);

  expect(undone).toMatchObject({
    kind: 'done',
    value: { takenBack: expect.toIncludeAllMembers([rule]), left: [rule] },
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

test('it opens no card for a task that started at once', async () => {
  const ctx = await setupTest();
  const granted = await ctx.grant('errand');

  expect({ granted, cards: await ctx.readCards() }).toStrictEqual({
    granted: expect.objectContaining({
      kind: 'refused',
      sentence:
        'That task started at once, so there is no rule to offer. The rules decide each action it takes.',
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

test("it lists the task's places on the card, with a rule for its sites and one for the rest", async () => {
  const ctx = await setupTest();

  await ctx.offer('letters');

  const [card] = await ctx.openCards();

  invariant(card?.description.kind === 'drawn', 'a card is open');

  expect(card.description.value.fields).toStrictEqual([
    { label: 'Tools', value: 'garden.write-to, web.open' },
    { label: 'Places', value: 'address sam@shop.example, host seeds.test' },
    {
      label: 'Change 1',
      value:
        'Add the rule "tools of this task": Allow garden.write-to or web.open when it widens no access, it reaches no place outside nixie, its cause is a tasks.run and its cause is this task.',
    },
    {
      label: 'Change 2',
      value:
        'Add the rule "tools of this task at its sites": Allow garden.write-to or web.open when it widens no access, every place it reaches is host seeds.test, its cause is a tasks.run and its cause is this task.',
    },
    {
      label: 'Change 3',
      value:
        'Add the rule "tools of this task at its other places": Allow garden.write-to or web.open when it widens no access, every place it reaches is address sam@shop.example, its cause is a tasks.run and its cause is this task.',
    },
    {
      label: 'Asks you first',
      value:
        "Before it reaches any place outside nixie that isn't listed here. To reach a listed address or room, it may contact any site on the way without asking.",
    },
  ]);
});

test('it lets the task reach the places on its card, and asks before any other', async () => {
  const ctx = await setupTest();

  await ctx.writeRule({ name: 'ask in runs', ruling: 'ask', cause: ['tasks.run'] });
  await ctx.offer('letters');

  const [card] = await ctx.openCards();

  await ctx.approve(card);

  const listed = await ctx.writeTo('letters', 'Sam@Shop.example');
  const other = await ctx.writeTo('letters', 'kim@shop.example');
  const nowhere = await ctx.writeTo('letters', '');
  const site = await ctx.openPageIn('letters', 'https://seeds.test/prices');
  const otherSite = await ctx.openPageIn('letters', 'https://slate.test/prices');
  const otherTask = await ctx.writeTo('tidy', 'sam@shop.example');

  expect({ listed, other, nowhere, site, otherSite, otherTask }).toStrictEqual({
    listed: 'done',
    other: 'asked',
    nowhere: 'asked',
    site: 'done',
    otherSite: 'asked',
    otherTask: 'asked',
  });
});

test('it takes back every exception the card added to your rule', async () => {
  const ctx = await setupTest();

  const ask: RuleBody = { name: 'ask in runs', ruling: 'ask', cause: ['tasks.run'] };

  await ctx.writeRule(ask);
  await ctx.offer('letters');

  const [card] = await ctx.openCards();

  await ctx.approve(card);
  await ctx.takeBack('letters');

  const left = await ctx.readRules();

  expect(left.map((rule) => rule.body)).toStrictEqual([ask]);
});

test('it opens one card by itself for a task that starts later, however often it looks', async () => {
  const ctx = await setupTest();
  const offered = await ctx.offer('tidy');
  const before = await ctx.readCards();

  await ctx.openCards();

  const cards = await ctx.openCards();

  expect({
    offered,
    before,
    cards: cards.map((card) => [card.operation, card.actorID]),
  }).toStrictEqual({
    offered: {
      changes: [
        'Add the rule `tools of this task`: **Allow** `garden.sow` when it widens no access, it reaches no place outside nixie, its cause is a `tasks.run` and its cause is `this task`.',
      ],
      mayStillAsk: [],
      refused: [],
      refusedPlaces: [],
      elsewhere:
        'any call that reaches a place outside nixie. To let the task reach one, add it to places with tasks_change',
    },
    before: [],
    cards: [['rules.grant-task', 'system/rules']],
  });
});

test.each(['errand', 'anything'])('it offers nothing for the task %s', async (taskID) => {
  const ctx = await setupTest();
  const offered = await ctx.offer(taskID);

  expect({ offered, cards: await ctx.openCards() }).toStrictEqual({ offered: null, cards: [] });
});

test('it offers nothing when your rules already let the task run', async () => {
  const ctx = await setupTest();

  await ctx.writeRule({ name: 'sowing', ruling: 'allow', effects: ['garden.sow'] });

  const offered = await ctx.offer('tidy');

  expect({ offered, cards: await ctx.openCards() }).toStrictEqual({ offered: null, cards: [] });
});

test('it reads your rules again as it opens the card', async () => {
  const ctx = await setupTest();

  await ctx.offer('tidy');
  await ctx.writeRule({ name: 'sowing', ruling: 'allow', effects: ['garden.sow'] });

  const cards = await ctx.openCards();

  expect(cards).toStrictEqual([]);
});

test('it closes the card that waits, and opens a new one, once the task is given more', async () => {
  const ctx = await setupTest();

  await ctx.offer('tidy');

  const [first] = await ctx.openCards();

  ctx.places.set('tidy', ['address sam@shop.example']);

  await ctx.offer('tidy');

  const between = await ctx.readCards();
  const [second, ...others] = await ctx.openCards();

  invariant(second?.description.kind === 'drawn', 'the new card is open');

  expect({
    between,
    others,
    isNew: second.id !== first?.id,
    places: second.description.value.fields.filter((field) => field.label === 'Places'),
  }).toStrictEqual({
    between: [],
    others: [],
    isNew: true,
    places: [{ label: 'Places', value: 'address sam@shop.example' }],
  });
});

test.each(['due', 'open'])('it leaves no card once the task ends with one %s', async (state) => {
  const ctx = await setupTest();

  await ctx.offer('tidy');

  const shown = state === 'open' ? await ctx.openCards() : await ctx.readCards();

  ctx.open.delete('tidy');

  await ctx.takeBack('tidy');

  expect({ shown: shown.length, left: await ctx.openCards() }).toStrictEqual({
    shown: state === 'open' ? 1 : 0,
    left: [],
  });
});

test('it leaves the task to ask once you say no, and opens no other card by itself', async () => {
  const ctx = await setupTest();

  await ctx.offer('tidy');

  const [card] = await ctx.openCards();

  await ctx.reject(card);

  const cards = await ctx.openCards();
  const sown = await ctx.workIn('tidy', 'garden.sow');

  expect({ cards, sown }).toStrictEqual({
    cards: [],
    sown: 'asked',
  });
});
