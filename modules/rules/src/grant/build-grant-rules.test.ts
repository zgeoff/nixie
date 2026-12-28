import { expect, expectTypeOf, test } from 'bun:test';
import { defineFeature, done } from '@heynixie/kernel';
import type { SubjectRef } from '@heynixie/kernel';
import { buildSubjectsService, startTestHost } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createRules } from '../create-rules.ts';
import type { RulesOptions } from '../create-rules.ts';
import { buildStubKeeper } from '../test-utils/build-stub-keeper.ts';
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
      uses: [],
      price: 0,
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
      'garden.open-gate': kit.operation({
        ...work,
        impact: () => ({ ...work.impact(), widensAccess: true }),
      }),
      'garden.stop': kit.operation({
        ...work,
        apply: async (tx, input) => {
          await rules.takeBackGrant(tx.wired, { type: 'garden.bed', id: input.bed });

          return done({ ok: true });
        },
      }),
    },
  });

  const web = buildTestFetch({ moves: new Map(), contacted: [] });

  // What each open subject was given by name.
  const open = new Map([
    ['tasks.task tidy', ['garden.sow']],
    ['tasks.task other', ['garden.sow']],
    ['tasks.task prices', ['web.open']],
    ['tasks.task errand', ['garden.sow']],
    ['tasks.task anything', []],
    ['tasks.task letters', ['garden.write-to', 'web.open']],
    ['garden.bed north', ['garden.sow']],
    ['garden.bed tidy', ['garden.sow']],
  ]);

  const places = new Map([['letters', ['address sam@shop.example', 'host seeds.test']]]);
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

  const readGrant = (subject: SubjectRef): Grant | null => {
    const operations = open.get(`${subject.type} ${subject.id}`);

    return operations === undefined
      ? null
      : {
          name: `the ${subject.id} work`,
          runType: readRunType(subject),
          actorID: 'assistant',
          runsAgain: !once.has(subject.id),
          operations,
          places: places.get(subject.id) ?? [],
          settings: [],
          had: null,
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
      leftOutOfOfferedRules: [],
      tapLevels: 'none',
      isPresent: () => false,
      latestWordWins: true,
      questionLimitMs: 60_000,
    },
    grants: { read: (_wired, subject) => Promise.resolve(readGrant(subject)) },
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
    'garden.stop',
    'kernel.answer',
    'kernel.questions',
    'rules.change',
    'rules.list',
    'rules.take-back-grant',
  ]);

  const assistant = testHost.host.capability({ id: 'assistant', label: 'the assistant' }, [
    'garden.open-gate',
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
    proposeEdit: (rule: string, base: number, body: RuleBody) =>
      assistant.act('rules.change', { kind: 'edit', rule, base, body }),
    openGate: async () => {
      const result = await assistant.act('garden.open-gate', { bed: 'north' });

      return result.kind;
    },
    stopBed: (bed: string) => owner.act('garden.stop', { bed }),
    trim: (subject: SubjectRef, operations: readonly string[]) =>
      testHost.host.writePorts((wired) =>
        rules.trimGrant(wired, subject, { operations, places: [] }),
      ),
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
    undo: (grantActionID: string) => owner.actByName('rules.take-back-grant', { grantActionID }),
    places,
    offer: (subject: SubjectRef) => {
      const grant = readGrant(subject);

      invariant(grant !== null, 'the subject is open');

      return testHost.host.writePorts((wired) =>
        rules.offerGrant(wired, subject, grant, [], false),
      );
    },
    openCards: async () => {
      await testHost.runWorker('rules.grant-offers');

      return readCards();
    },
    writeTo: async (subject: SubjectRef, to: string) => {
      const capability = testHost.host.capability(
        { id: 'assistant', label: 'the assistant' },
        ['garden.write-to'],
        {
          cause: [subject, { type: readRunType(subject), id: 'run-1' }],
        },
      );

      const result = await capability.act('garden.write-to', { to });

      return result.kind;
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
          'Change your rule "ask in runs" from: Ask before any action when its cause is a tasks.run. To: Ask before any action when its cause is a tasks.run, except when every effect it has is garden.sow, it doesn\'t let nixie do more, it reaches no place outside nixie, its cause is a tasks.run and its cause is this task.',
      },
      {
        label: 'Change 2',
        value:
          'Add the rule "tools of this task": Allow garden.sow when it doesn\'t let nixie do more, it reaches no place outside nixie, its cause is a tasks.run and its cause is this task.',
      },
      {
        label: 'Outside this grant',
        value: 'Your other rules decide whether nixie asks before reaching a place outside nixie',
      },
    ],
    approveLabel: 'Let the task run without asking',
  });
});

test('it says on the card why a tool may still ask', async () => {
  const ctx = await setupTest();

  await ctx.writeRule({
    name: 'ask at night',
    ruling: 'ask',
    effects: ['garden.sow'],
    condition: 'now.getHours("UTC") > 21',
    note: 'late at night',
  });

  await ctx.grant({ type: 'tasks.task', id: 'tidy' });

  const [card] = await ctx.readCards();

  invariant(card?.description.kind === 'drawn', 'a card is open');

  expect(card.description.value.fields).toContainEqual({
    label: 'May still ask',
    value: 'garden.sow: an ask rule that reads the call can still ask',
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

test('it writes nothing when the task got one more place after you saw its card', async () => {
  const ctx = await setupTest();

  await ctx.grant({ type: 'tasks.task', id: 'letters' });

  const [card] = await ctx.readCards();

  ctx.places.set('letters', [...(ctx.places.get('letters') ?? []), 'address kim@shop.example']);

  const answered = await ctx.approve(card);
  const rules = await ctx.readRules();

  invariant(answered.kind === 'done', 'the answer was heard');

  expect({ answered: answered.value.kind, rules }).toStrictEqual({ answered: 'stale', rules: [] });
});

test('it warns that one address in a granted domain is denied on the offer and the card', async () => {
  const ctx = await setupTest();

  ctx.places.set('letters', ['address *@example.org']);

  await ctx.writeRule({
    name: 'blocked recipient',
    ruling: 'deny',
    effects: ['garden.write-to'],
    impact: { destinations: [{ kind: 'address', in: ['lee@example.org'] }] },
  });

  const offered = await ctx.offer({ type: 'tasks.task', id: 'letters' });
  const [card] = await ctx.openCards();

  invariant(card?.description.kind === 'drawn', 'a card is open');

  expect({
    asking: offered?.mayStillAsk,
    refused: offered?.refusedPlaces,
    warning: card.description.value.fields.find((field) => field.label === 'May still ask'),
  }).toStrictEqual({
    asking: ['garden.write-to'],
    refused: [],
    warning: {
      label: 'May still ask',
      value: 'garden.write-to: a deny rule may still refuse this call',
    },
  });
});

test('it warns that a listed site is temporarily denied on the offer and the card', async () => {
  const ctx = await setupTest();

  ctx.places.set('prices', ['host pond.test']);

  await ctx.writeRule({
    name: 'pause visits',
    ruling: 'deny',
    expiresAtMs: Date.UTC(2090, 0, 1),
    impact: { destinations: [{ kind: 'host', in: ['pond.test'] }] },
  });

  const offered = await ctx.offer({ type: 'tasks.task', id: 'prices' });
  const [card] = await ctx.openCards();

  invariant(card?.description.kind === 'drawn', 'a card is open');

  expect({
    asking: offered?.mayStillAsk,
    refused: offered?.refusedPlaces,
    warning: card.description.value.fields.find((field) => field.label === 'May still ask'),
  }).toStrictEqual({
    asking: ['web.open'],
    refused: [],
    warning: { label: 'May still ask', value: 'web.open: a deny rule may still refuse this call' },
  });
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

  const offered = await ctx.offer({ type: 'tasks.task', id: 'letters' });
  const [card] = await ctx.openCards();

  invariant(card?.description.kind === 'drawn', 'a card is open');

  const labels = new Set(['May still ask', 'Your rules still deny', 'Places your rules deny']);

  const fields = card.description.value.fields.filter((field) => labels.has(field.label));

  expect({ offered, fields }).toMatchObject({
    offered: { mayStillAsk: [], refusedPlaces: ['every site', 'address kim@shop.example'] },
    fields: [{ label: 'Places your rules deny', value: 'every site, address kim@shop.example' }],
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

test("it still asks under the assistant's edit of your rule once you stop the work it excepted", async () => {
  const ctx = await setupTest();
  const rule = await ctx.writeRule({ name: 'visits', ruling: 'ask', cause: ['garden.visit'] });

  await ctx.grant({ type: 'garden.bed', id: 'north' });

  const [card] = await ctx.readCards();

  await ctx.approve(card);

  const granted = await ctx.readRules();

  const except = granted.find((one) => one.rule === rule)?.body?.except ?? [];

  await ctx.proposeEdit(rule, 2, {
    name: 'gate',
    ruling: 'allow',
    effects: ['garden.open-gate'],
    except,
  });

  const [edit] = await ctx.readCards();

  await ctx.approve(edit);

  const before = await ctx.openGate();

  await ctx.stopBed('north');

  const left = await ctx.readRules();
  const after = await ctx.openGate();

  expect({ before, bodies: left.map((one) => one.body), after }).toStrictEqual({
    before: 'asked',
    bodies: [{ name: 'gate', ruling: 'allow', effects: ['garden.open-gate'] }],
    after: 'asked',
  });
});

test('it goes on under your own allow, asking nothing, once nixie ends the work it excepted', async () => {
  const ctx = await setupTest();

  const bed = { type: 'garden.bed', id: 'north' };

  const rule = await ctx.writeRule({ name: 'visits', ruling: 'ask', cause: ['garden.visit'] });

  await ctx.grant(bed);

  const [card] = await ctx.readCards();

  await ctx.approve(card);

  const granted = await ctx.readRules();

  const except = granted.find((one) => one.rule === rule)?.body?.except ?? [];

  await ctx.editRule(rule, 2, {
    name: 'gate',
    ruling: 'allow',
    effects: ['garden.open-gate'],
    except,
  });

  const before = await ctx.openGate();

  await ctx.takeBack(bed);

  const left = await ctx.readRules();
  const after = await ctx.openGate();

  expect({ before, bodies: left.map((one) => one.body), after }).toStrictEqual({
    before: 'done',
    bodies: [{ name: 'gate', ruling: 'allow', effects: ['garden.open-gate'] }],
    after: 'done',
  });
});

test('it still says that you wrote the note of your rule once the work it excepted loses a tool', async () => {
  const ctx = await setupTest();

  const bed = { type: 'garden.bed', id: 'north' };

  ctx.open.set('garden.bed north', ['garden.sow', 'garden.dig']);

  const rule = await ctx.writeRule({ name: 'visits', ruling: 'ask', cause: ['garden.visit'] });

  await ctx.grant(bed);

  const [card] = await ctx.readCards();

  await ctx.approve(card);

  const granted = await ctx.readRules();

  const except = granted.find((one) => one.rule === rule)?.body?.except ?? [];

  await ctx.editRule(rule, 2, {
    name: 'late visits',
    ruling: 'ask',
    cause: ['garden.visit'],
    condition: 'now.getHours("UTC") > 21',
    note: 'late in the day',
    except,
  });

  await ctx.trim(bed, ['garden.dig']);

  const trimmed = await ctx.readRules();

  const left = trimmed.find((one) => one.rule === rule);

  expect({
    kept: left?.body?.except?.map((one) => one.effects),
    noteBy: left?.words?.condition?.noteBy,
  }).toStrictEqual({ kept: [['garden.dig']], noteBy: 'you' });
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

test('it undoes one card of a task, and leaves the rule that another card gave it', async () => {
  const ctx = await setupTest();
  const first = await ctx.grant({ type: 'tasks.task', id: 'tidy' });
  const [firstCard] = await ctx.readCards();

  await ctx.approve(firstCard);

  ctx.open.set('tasks.task tidy', ['garden.sow', 'garden.dig']);

  await ctx.grant({ type: 'tasks.task', id: 'tidy' });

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
  const granted = await ctx.grant({ type: 'tasks.task', id: 'tidy' });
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
  const granted = await ctx.grant({ type: 'tasks.task', id: 'letters' });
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
  const granted = await ctx.grant({ type: 'tasks.task', id: 'tidy' });
  const [card] = await ctx.readCards();

  await ctx.approve(card);

  invariant(granted.kind === 'asked', `the grant ended ${granted.kind}`);

  const before = await ctx.workIn({ type: 'tasks.task', id: 'tidy' }, 'garden.sow');
  const undone = await ctx.undo(granted.actionID);
  const after = await ctx.workIn({ type: 'tasks.task', id: 'tidy' }, 'garden.sow');

  expect({ before, undone, after }).toMatchObject({
    before: 'done',
    undone: { kind: 'done', value: { takenBack: expect.arrayContaining([rule]), left: [] } },
    after: 'asked',
  });
});

test('it refuses to undo an action that wrote no rules', async () => {
  const ctx = await setupTest();
  const undone = await ctx.undo('no-such-action');

  expect(undone).toMatchObject({ kind: 'refused', refusal: { code: 'missing' } });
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
              'Change your rule "ask in visits" from: Ask before any action when its cause is a garden.visit. To: Ask before any action when its cause is a garden.visit, except when every effect it has is garden.sow, it doesn\'t let nixie do more, it reaches no place outside nixie, its cause is a garden.visit and its cause is this bed.',
          },
          {
            label: 'Change 2',
            value:
              'Add the rule "tools of this bed": Allow garden.sow when it doesn\'t let nixie do more, it reaches no place outside nixie, its cause is a garden.visit and its cause is this bed.',
          },
          {
            label: 'Outside this grant',
            value:
              'Your other rules decide whether nixie asks before reaching a place outside nixie',
          },
        ],
        approveLabel: 'Let the bed run without asking',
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

test('it opens no card for a task that started at once', async () => {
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

test("it lists the task's places on the card, with a rule for its sites and one for the rest", async () => {
  const ctx = await setupTest();

  await ctx.offer({ type: 'tasks.task', id: 'letters' });

  const [card] = await ctx.openCards();

  invariant(card?.description.kind === 'drawn', 'a card is open');

  expect(card.description.value.fields).toStrictEqual([
    { label: 'Tools', value: 'garden.write-to, web.open' },
    { label: 'Places', value: 'address sam@shop.example, host seeds.test' },
    {
      label: 'Change 1',
      value:
        'Add the rule "tools of this task": Allow garden.write-to or web.open when it doesn\'t let nixie do more, it reaches no place outside nixie, its cause is a tasks.run and its cause is this task.',
    },
    {
      label: 'Change 2',
      value:
        'Add the rule "tools of this task at its sites": Allow garden.write-to or web.open when it doesn\'t let nixie do more, every place it reaches is host seeds.test, its cause is a tasks.run and its cause is this task.',
    },
    {
      label: 'Change 3',
      value:
        'Add the rule "tools of this task at its other places": Allow garden.write-to or web.open when it doesn\'t let nixie do more, every place it reaches is address sam@shop.example, its cause is a tasks.run and its cause is this task.',
    },
    {
      label: 'Outside this grant',
      value:
        "Your other rules decide whether nixie asks before reaching a place outside nixie that isn't listed here. To reach a listed address or room, it may contact any site on the way without asking.",
    },
  ]);
});

test.each<[string, string, 'done' | 'asked']>([
  ['jo@xn--bcher-kva.example', 'jo@bücher.example', 'done'],
  ['jo@bücher.example', 'jo@xn--bcher-kva.example', 'done'],
  ['jo@bücher.example', 'sam@xn--bcher-kva.example', 'asked'],
  ['*@bücher.example', 'jo@xn--bcher-kva.example', 'asked'],
])('it applies a stored grant for %s to %s as %s', async (granted, recipient, result) => {
  const ctx = await setupTest();

  const letters = { type: 'tasks.task', id: 'letters' };

  ctx.places.set('letters', [`address ${granted}`]);

  await ctx.writeRule({ name: 'ask in runs', ruling: 'ask', cause: ['tasks.run'] });
  await ctx.offer(letters);

  const [card] = await ctx.openCards();

  await ctx.approve(card);

  const outcome = await ctx.writeTo(letters, recipient);

  expect(outcome).toBe(result);
});

test('it lets the task reach the places on its card, and asks before any other', async () => {
  const ctx = await setupTest();

  await ctx.writeRule({ name: 'ask in runs', ruling: 'ask', cause: ['tasks.run'] });
  await ctx.offer({ type: 'tasks.task', id: 'letters' });

  const [card] = await ctx.openCards();

  await ctx.approve(card);

  const letters = { type: 'tasks.task', id: 'letters' };

  const listed = await ctx.writeTo(letters, 'Sam@Shop.example');
  const other = await ctx.writeTo(letters, 'kim@shop.example');
  const nowhere = await ctx.writeTo(letters, '');
  const site = await ctx.openPageIn(letters, 'https://seeds.test/prices');
  const otherSite = await ctx.openPageIn(letters, 'https://slate.test/prices');
  const otherTask = await ctx.writeTo({ type: 'tasks.task', id: 'tidy' }, 'sam@shop.example');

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
  await ctx.offer({ type: 'tasks.task', id: 'letters' });

  const [card] = await ctx.openCards();

  await ctx.approve(card);
  await ctx.takeBack({ type: 'tasks.task', id: 'letters' });

  const left = await ctx.readRules();

  expect(left.map((rule) => rule.body)).toStrictEqual([ask]);
});

test('it opens one card by itself for a task that starts later, however often it looks', async () => {
  const ctx = await setupTest();
  const offered = await ctx.offer({ type: 'tasks.task', id: 'tidy' });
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
        "Add the rule `tools of this task`: **Allow** `garden.sow` when it doesn't let nixie do more, it reaches no place outside nixie, its cause is a `tasks.run` and its cause is `this task`.",
      ],
      mayStillAsk: [],
      refused: [],
      refusedPlaces: [],
      elsewhere: 'Other rules decide whether nixie asks before reaching a place outside nixie',
    },
    before: [],
    cards: [['rules.grant', 'system/rules']],
  });
});

test.each(['errand', 'anything'])('it offers nothing for the task %s', async (taskID) => {
  const ctx = await setupTest();
  const offered = await ctx.offer({ type: 'tasks.task', id: taskID });

  expect({ offered, cards: await ctx.openCards() }).toStrictEqual({ offered: null, cards: [] });
});

test('it offers nothing when your rules already let the task run', async () => {
  const ctx = await setupTest();

  await ctx.writeRule({ name: 'sowing', ruling: 'allow', effects: ['garden.sow'] });

  const offered = await ctx.offer({ type: 'tasks.task', id: 'tidy' });

  expect({ offered, cards: await ctx.openCards() }).toStrictEqual({ offered: null, cards: [] });
});

test('it reads your rules again as it opens the card', async () => {
  const ctx = await setupTest();

  await ctx.offer({ type: 'tasks.task', id: 'tidy' });
  await ctx.writeRule({ name: 'sowing', ruling: 'allow', effects: ['garden.sow'] });

  const cards = await ctx.openCards();

  expect(cards).toStrictEqual([]);
});

test('it closes the card that waits, and opens a new one, once the task is given more', async () => {
  const ctx = await setupTest();

  await ctx.offer({ type: 'tasks.task', id: 'tidy' });

  const [first] = await ctx.openCards();

  ctx.places.set('tidy', ['address sam@shop.example']);

  await ctx.offer({ type: 'tasks.task', id: 'tidy' });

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

  await ctx.offer({ type: 'tasks.task', id: 'tidy' });

  const shown = state === 'open' ? await ctx.openCards() : await ctx.readCards();

  ctx.open.delete('tasks.task tidy');

  await ctx.takeBack({ type: 'tasks.task', id: 'tidy' });

  expect({ shown: shown.length, left: await ctx.openCards() }).toStrictEqual({
    shown: state === 'open' ? 1 : 0,
    left: [],
  });
});

test('it leaves the task to ask once you say no, and opens no other card by itself', async () => {
  const ctx = await setupTest();

  await ctx.offer({ type: 'tasks.task', id: 'tidy' });

  const [card] = await ctx.openCards();

  await ctx.reject(card);

  const cards = await ctx.openCards();
  const sown = await ctx.workIn({ type: 'tasks.task', id: 'tidy' }, 'garden.sow');

  expect({ cards, sown }).toStrictEqual({
    cards: [],
    sown: 'asked',
  });
});
