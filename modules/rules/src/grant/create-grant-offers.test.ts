import { expect, test } from 'bun:test';
import { defineFeature, done } from '@heynixie/kernel';
import type { SubjectRef } from '@heynixie/kernel';
import { buildSubjectsService, startTestHost } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createRules } from '../create-rules.ts';
import { buildTestFetch } from '../test-utils/build-test-fetch.ts';
import type { RuleBody } from '../types.ts';
import type { Grant } from './types.ts';

async function setupTest() {
  const kit = defineFeature<object>()({
    name: 'garden',
    subjects: { bed: { shortIDPrefix: 'bed', forget: 'plain' } },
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

  const stopBed = kit.port((tx, id: string) => tx.stopCause({ type: 'garden.bed', id }));

  const garden = kit.feature({
    operations: {
      'garden.sow': work,
      'garden.dig': work,
      'garden.weed': work,
      'garden.plant': { ...work, effects: ['garden.plant', 'garden.dig'] },
      'garden.browse': { ...work, effects: ['garden.browse', 'web.open'] },
    },
  });

  const web = buildTestFetch({ moves: new Map(), contacted: [] });
  const subject = { type: 'tasks.task', id: 'tidy' };

  const first: Grant = {
    name: 'the task "Tidy the beds"',
    runType: 'tasks.run',
    actorID: 'assistant',
    runsAgain: true,
    operations: ['garden.sow'],
    places: [],
    settings: [],
    had: null,
  };

  const grants = new Map([['tidy', first]]);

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
      leftOutOfOfferedRules: [],
      tapLevels: 'none',
      isPresent: () => false,
      latestWordWins: true,
      questionLimitMs: 60 * 60 * 1000,
    },
    grants: { read: (_wired, asked) => Promise.resolve(grants.get(asked.id) ?? null) },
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
    startMs: Date.UTC(2031, 2, 3),
  });

  const owner = testHost.host.capability({ id: 'owner', label: 'you' }, [
    'kernel.answer',
    'kernel.questions',
    'rules.change',
    'rules.list',
  ]);

  const runCards = async () => {
    await testHost.runWorker('rules.grant-offers');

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

  const offerGrant = (grant: Grant, cause: readonly SubjectRef[], probeCoverage: boolean) =>
    testHost.host.writePorts((wired) =>
      rules.offerGrant(wired, subject, grant, cause, probeCoverage),
    );

  return {
    first,
    offerGrant,
    grants,
    runCards,
    answer,
    answerSeen,
    offer: (grant: Grant, cause: readonly SubjectRef[] = []) => {
      grants.set('tidy', grant);

      return offerGrant(grant, cause, false);
    },
    stopBed: (id: string) => testHost.host.writePorts((wired) => stopBed(wired, id)),
    trim: (grant: Grant) =>
      testHost.host.writePorts((wired) => rules.trimGrant(wired, subject, grant)),
    settle: (grant: Grant, kept: Grant) =>
      testHost.host.writePorts((wired) =>
        rules.trimGrant(wired, subject, grant, [[Number.MAX_SAFE_INTEGER, kept]]),
      ),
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
  { operation: 'garden.plant', effects: ['garden.plant', 'garden.dig'] },
  { operation: 'garden.browse', effects: ['garden.browse'] },
])('it restores only the approved tool and grantable effects for $operation', async (row) => {
  const ctx = await setupTest();

  const approved = { ...ctx.first, operations: ['garden.sow', row.operation] };

  const current = {
    ...approved,
    operations: [...approved.operations, 'garden.dig', 'garden.weed'],
    had: ctx.first,
  };

  await ctx.offer({ ...approved, operations: [...approved.operations, 'garden.weed'] });
  await ctx.answer('approve');
  await ctx.trim(approved);
  await ctx.offer(current);
  await ctx.answer('reject');
  await ctx.settle(current, ctx.first);

  const [card] = await ctx.runCards();

  invariant(card?.description.kind === 'drawn', 'a card is open');

  await ctx.answerSeen(card, 'approve');

  const rules = await ctx.readRules();

  expect({
    added: card.description.value.fields.filter((field) => field.label === 'Added tools'),
    effects: rules.map((body) => body?.effects),
  }).toStrictEqual({
    added: [{ label: 'Added tools', value: row.operation }],
    effects: [[...row.effects], ['garden.sow']],
  });
});

test('it keeps a due restoration restricted when the settings change', async () => {
  const ctx = await setupTest();

  const approved = { ...ctx.first, operations: ['garden.sow', 'garden.weed'] };

  const current = {
    ...approved,
    operations: [...approved.operations, 'garden.dig'],
    had: ctx.first,
  };

  await ctx.offer(approved);
  await ctx.answer('approve');
  await ctx.offer(current);
  await ctx.answer('reject');
  await ctx.settle(current, ctx.first);
  await ctx.offer({ ...current, settings: [{ label: 'Skills', before: [], after: ['Herbs'] }] });

  const [card] = await ctx.runCards();

  invariant(card?.description.kind === 'drawn');

  const added = card.description.value.fields.filter((field) => field.label === 'Added tools');

  expect(added).toStrictEqual([{ label: 'Added tools', value: 'garden.weed' }]);
});

test('it offers a new tool after probing coverage with a restored card open', async () => {
  const ctx = await setupTest();

  const approved = { ...ctx.first, operations: ['garden.sow', 'garden.weed'] };
  const current = { ...approved, had: ctx.first };

  await ctx.offer(approved);
  await ctx.answer('approve');
  await ctx.settle(current, ctx.first);

  const [restored] = await ctx.runCards();

  invariant(restored?.description.kind === 'drawn');

  await ctx.offerGrant(current, [], true);
  await ctx.offer({ ...current, operations: [...current.operations, 'garden.dig'] });

  const [card] = await ctx.runCards();

  invariant(card?.description.kind === 'drawn');

  const added = card.description.value.fields.filter((field) => field.label === 'Added tools');

  expect(added).toStrictEqual([{ label: 'Added tools', value: 'garden.weed, garden.dig' }]);
});

test('it suppresses a refresh when the open card has no basis', async () => {
  const ctx = await setupTest();

  await ctx.offer(ctx.first);

  const [card] = await ctx.runCards();

  invariant(card?.description.kind === 'drawn');

  ctx.grants.delete('tidy');

  const offered = await ctx.offerGrant(ctx.first, [], false);

  expect({ offered, cards: await ctx.runCards() }).toStrictEqual({ offered: null, cards: [] });
});

test('it opens no card, then or later, when a rule of yours refuses it', async () => {
  const ctx = await setupTest();

  await ctx.writeRule({ name: 'no cards', ruling: 'deny', effects: ['rules.grant'] });
  await ctx.offer(ctx.first);

  const first = await ctx.runCards();
  const second = await ctx.runCards();

  expect({ first, second }).toStrictEqual({ first: [], second: [] });
});

test('it opens the card with what led to the offer as its cause', async () => {
  const ctx = await setupTest();

  await ctx.offer(ctx.first, [{ type: 'garden.bed', id: 'north' }]);

  const cards = await ctx.runCards();

  expect(cards.map((card) => card.cause)).toStrictEqual([[{ type: 'garden.bed', id: 'north' }]]);
});

test('it still opens the card, with no cause, once what led to the offer was stopped', async () => {
  const ctx = await setupTest();

  await ctx.offer(ctx.first, [{ type: 'garden.bed', id: 'north' }]);
  await ctx.stopBed('north');

  const first = await ctx.runCards();
  const second = await ctx.runCards();

  expect({ causes: first.map((card) => card.cause), second }).toStrictEqual({
    causes: [[]],
    second: first,
  });
});

test('it opens no other card by itself once one lapses', async () => {
  const ctx = await setupTest();

  await ctx.offer(ctx.first);

  const before = await ctx.runCards();

  await ctx.passHours(2);

  const after = await ctx.runCards();

  expect({ before: before.length, after }).toStrictEqual({ before: 1, after: [] });
});

test('it asks about a change after an earlier card lapsed', async () => {
  const ctx = await setupTest();

  await ctx.offer(ctx.first);
  await ctx.runCards();
  await ctx.passHours(2);
  await ctx.offer({ ...ctx.first, operations: ['garden.sow', 'garden.dig'] });

  const cards = await ctx.runCards();

  expect(cards.map((card) => card.operation)).toStrictEqual(['rules.grant']);
});

test('it opens no card for a skill change alone', async () => {
  const ctx = await setupTest();

  await ctx.offer(ctx.first);
  await ctx.answer('approve');

  const offered = await ctx.offer({
    ...ctx.first,
    had: { operations: ['garden.sow'], places: [] },
    settings: [{ label: 'Skills', before: ['Sowing'], after: ['Pruning'] }],
  });

  expect({ offered, cards: await ctx.runCards() }).toStrictEqual({ offered: null, cards: [] });
});

test('it names only the tool that a change adds, with the skill before and after', async () => {
  const ctx = await setupTest();

  await ctx.offer(ctx.first);
  await ctx.answer('approve');

  await ctx.offer({
    ...ctx.first,
    operations: ['garden.sow', 'garden.dig'],
    had: { operations: ['garden.sow'], places: [] },
    settings: [{ label: 'Skills', before: ['Sowing'], after: ['Pruning'] }],
  });

  const [card] = await ctx.runCards();

  invariant(card?.description.kind === 'drawn', 'a card is open');

  expect(card.description.value).toStrictEqual({
    sentence: 'Let the task "Tidy the beds" do more without asking',
    fields: [
      { label: 'Added tools', value: 'garden.dig' },
      { label: 'Skills', value: 'from "Sowing" to "Pruning"' },
      {
        label: 'Change 1',
        value:
          'Add the rule "tools of this task": Allow garden.dig when it doesn\'t let nixie do more, it reaches no place outside nixie, its cause is a tasks.run and its cause is this task.',
      },
      {
        label: 'Outside this grant',
        value: 'Your other rules decide whether nixie asks before reaching a place outside nixie',
      },
    ],
    approveLabel: 'Let the task run without asking',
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
    had: { operations: ['garden.sow'], places: [] },
  });

  await ctx.answer('reject');

  expect({ rules: await ctx.readRules(), cards: await ctx.runCards() }).toStrictEqual({
    rules: agreed,
    cards: [],
  });
});

test('it asks about a later change after you said no to one before it', async () => {
  const ctx = await setupTest();

  await ctx.offer(ctx.first);
  await ctx.answer('reject');
  await ctx.offer({ ...ctx.first, operations: ['garden.sow', 'garden.dig'] });
  await ctx.answer('approve');

  const rules = await ctx.readRules();

  expect(rules.map((body) => body?.effects)).toStrictEqual([['garden.sow', 'garden.dig']]);
});

test('it writes nothing for a yes to a card whose task has changed skills since', async () => {
  const ctx = await setupTest();

  await ctx.offer({
    ...ctx.first,
    settings: [{ label: 'Skills', before: null, after: ['Sowing'] }],
  });

  const [card] = await ctx.runCards();

  ctx.grants.set('tidy', {
    ...ctx.first,
    settings: [{ label: 'Skills', before: null, after: ['Pruning'] }],
  });

  const answered = await ctx.answerSeen(card, 'approve');

  expect({ answered, rules: await ctx.readRules() }).toStrictEqual({
    answered: expect.objectContaining({ value: expect.objectContaining({ kind: 'stale' }) }),
    rules: [],
  });
});

test.each([
  ['a listed site', 'host seeds.test', 'https://seeds.test/beds'],
  ['a site of a pattern', 'host *.seeds.test', 'https://shop.seeds.test/beds'],
])('it lets a task do at %s what no standing rule covers', async (_title, place, url) => {
  const ctx = await setupTest();

  await ctx.offer({ ...ctx.first, operations: ['web.open'], places: [place] });
  await ctx.answer('approve');

  const listed = await ctx.openPage(url);
  const other = await ctx.openPage('https://slate.test/beds');

  expect({ listed, other }).toStrictEqual({ listed: 'done', other: 'asked' });
});

test('it takes a site that the task lost out of its rules, and keeps the other', async () => {
  const ctx = await setupTest();

  const grant = {
    ...ctx.first,
    operations: ['web.open'],
    places: ['host seeds.test', 'host slate.test'],
  };

  await ctx.offer(grant);
  await ctx.answer('approve');
  await ctx.trim({ ...grant, places: ['host slate.test'] });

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
  await ctx.offer(ctx.first);
  await ctx.answer('approve');

  await ctx.offer({
    ...ctx.first,
    operations: ['garden.sow', 'web.open'],
    places: ['host seeds.test'],
    had: { operations: ['garden.sow'], places: [] },
  });

  await ctx.answer('approve');

  const listed = await ctx.openPage('https://seeds.test/beds');
  const other = await ctx.openPage('https://slate.test/beds');

  expect({ listed, other }).toStrictEqual({ listed: 'done', other: 'asked' });
});
