import { expect, test } from 'bun:test';
import { defineFeature, done } from '@heynixie/kernel';
import { buildSubjectsService, startTestHost } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createRules } from '../create-rules.ts';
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

  let listings = 0;

  const garden = kit.feature({
    usableBy: ['you'],
    features: () => {
      listings += 1;

      return [];
    },
    operations: {
      'garden.sow': work,
      'garden.watch': { ...work, effects: [] },
      'garden.dig': work,
      'garden.weed': work,
      'garden.plant': { ...work, effects: ['garden.plant', 'garden.dig'] },
    },
  });

  const subject = { type: 'tasks.task', id: 'tidy' };

  const task: Grant = {
    name: 'the task "Tidy the beds"',
    runType: 'tasks.run',
    actorID: 'assistant',
    runsAgain: true,
    operations: ['garden.sow'],
    places: [],
    settings: [],
    had: null,
  };

  const grants = new Map([[subject.id, task]]);

  const rules = createRules({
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
      questionLimitMs: 60 * 60 * 1000,
    },
    grants: { read: (_wired, asked) => Promise.resolve(grants.get(asked.id) ?? null) },
  });

  // Before 0.190.0 the event of a yes held no payload. Set it to false to store events as 0.189.3 did.
  const release = { keepsOperations: true };

  const first = await startTestHost({
    features: [rules.feature, garden],
    services: [buildSubjectsService('tasks', ['task', 'run'])],
    actors: [
      { id: 'owner', label: 'you' },
      { id: 'assistant', label: 'the assistant' },
    ],
    policy: rules.policy,
    scrubPayload: (event) =>
      event.kind === 'rules.task-rule-written' && !release.keepsOperations ? {} : event.payload,
    startMs: Date.UTC(2031, 2, 3),
  });

  const running = { testHost: first };

  const buildOwner = () =>
    running.testHost.host.capability({ id: 'owner', label: 'you' }, [
      'kernel.answer',
      'kernel.questions',
      'rules.list',
    ]);

  const openCards = async () => {
    await running.testHost.runWorker('rules.grant-offers');

    const listed = await buildOwner().act('kernel.questions', { state: 'open' });

    invariant(listed.kind === 'done', 'you can list the questions');

    return listed.value;
  };

  return {
    task,
    countListings: () => listings,
    release,
    openCards,
    offer: async (grant: Grant) => {
      grants.set(subject.id, grant);

      await running.testHost.host.writePorts((wired) =>
        rules.offerGrant(wired, subject, grant, [], false),
      );
    },
    answer: async (choice: 'approve' | 'reject') => {
      const [card] = await openCards();

      invariant(card?.description.kind === 'drawn', 'a card is open');

      const answered = await buildOwner().act('kernel.answer', {
        questionID: card.id,
        choice,
        seenDescriptionVersion: card.description.version,
      });

      invariant(answered.kind === 'done', 'you can answer the card');
    },
    trim: async (grant: Grant, history: Parameters<typeof rules.trimGrant>[3] = []) => {
      grants.set(subject.id, grant);

      await running.testHost.host.writePorts((wired) =>
        rules.trimGrant(wired, subject, grant, history),
      );
    },
    readHeadSeq: () => running.testHost.read(rules.feature, (tx) => tx.readHeadSeq()),

    // Starts nixie again on newer projections, so it builds every table of the rules from the log.
    upgrade: async () => {
      running.testHost = await running.testHost.restart([
        {
          ...rules.feature,
          projections: Array.from(rules.feature.projections, (projection) => ({
            ...projection,
            version: projection.version + 1,
          })),
        },
        garden,
      ]);
    },
    readWrittenEvents: async () => {
      const log = await running.testHost.readOpenedLog();

      return log
        .filter((event) => event.envelope.kind === 'rules.task-rule-written')
        .map((event) => ({ clear: event.envelope.clear, texts: event.texts }));
    },
    readEffects: async () => {
      const listed = await buildOwner().act('rules.list', {});

      invariant(listed.kind === 'done', 'you can list the rules');

      return listed.value.map((rule) => rule.body?.effects);
    },
    workInTask: async (operation: 'garden.sow' | 'garden.weed' | 'garden.plant') => {
      const capability = running.testHost.host.capability(
        { id: 'assistant', label: 'the assistant' },
        [operation],
        { cause: [subject, { type: 'tasks.run', id: 'run-1' }] },
      );

      const result = await capability.act(operation, {});

      return result.kind;
    },
  };
}

test('it stores a yes and a trim in the shape of 0.189.3 when no operations are kept', async () => {
  const ctx = await setupTest();

  ctx.release.keepsOperations = false;

  await ctx.offer({ ...ctx.task, operations: ['garden.sow', 'garden.weed'] });
  await ctx.answer('approve');
  await ctx.trim(ctx.task);

  const shared = {
    taskType: 'tasks.task',
    taskID: 'tidy',
    actionID: expect.any(String),
    blocks: 0,
    leavesSome: false,
  };

  const written = await ctx.readWrittenEvents();

  expect(written).toStrictEqual([
    { clear: { ...shared, change: 'added', version: 1 }, texts: ['{}'] },
    { clear: { ...shared, change: 'taken-out', version: 2 }, texts: ['{}'] },
    { clear: { ...shared, change: 'added', version: 2 }, texts: ['{}'] },
  ]);
});

test('it asks per use, and offers no card, for a tool that a task with an older yes got back', async () => {
  const ctx = await setupTest();

  const kept = { ...ctx.task, operations: ['garden.sow', 'garden.plant'] };

  ctx.release.keepsOperations = false;

  await ctx.offer({ ...kept, operations: [...kept.operations, 'garden.weed'] });
  await ctx.answer('approve');
  await ctx.trim(kept);

  ctx.release.keepsOperations = true;

  await ctx.upgrade();

  const lostSeq = await ctx.readHeadSeq();

  await ctx.trim(kept, [[lostSeq, ctx.task]]);

  expect({
    effects: await ctx.readEffects(),
    cards: await ctx.openCards(),
    sow: await ctx.workInTask('garden.sow'),
    plant: await ctx.workInTask('garden.plant'),
    weed: await ctx.workInTask('garden.weed'),
  }).toStrictEqual({
    effects: [['garden.sow']],
    cards: [],
    sow: 'done',
    plant: 'asked',
    weed: 'asked',
  });
});

test('it changes nothing more when the trim of an older yes runs again after a replay', async () => {
  const ctx = await setupTest();

  const kept = { ...ctx.task, operations: ['garden.sow', 'garden.plant'] };

  ctx.release.keepsOperations = false;

  await ctx.offer({ ...kept, operations: [...kept.operations, 'garden.weed'] });
  await ctx.answer('approve');
  await ctx.trim(kept);

  ctx.release.keepsOperations = true;

  await ctx.upgrade();

  const lostSeq = await ctx.readHeadSeq();

  await ctx.trim(kept, [[lostSeq, ctx.task]]);

  const written = await ctx.readWrittenEvents();

  await ctx.upgrade();
  await ctx.trim(kept, [[lostSeq, ctx.task]]);

  expect({
    written: await ctx.readWrittenEvents(),
    effects: await ctx.readEffects(),
    cards: await ctx.openCards(),
  }).toStrictEqual({ written, effects: [['garden.sow']], cards: [] });
});

test('it never offers the tool you said no to when it trims an older yes', async () => {
  const ctx = await setupTest();

  const approved = { ...ctx.task, operations: ['garden.sow', 'garden.plant'] };
  const current = { ...approved, operations: [...approved.operations, 'garden.weed'] };

  ctx.release.keepsOperations = false;

  await ctx.offer(approved);
  await ctx.answer('approve');

  ctx.release.keepsOperations = true;

  await ctx.upgrade();
  await ctx.offer({ ...current, had: approved });
  await ctx.answer('reject');

  const lostSeq = await ctx.readHeadSeq();

  await ctx.trim(current, [[lostSeq, ctx.task]]);

  expect({ effects: await ctx.readEffects(), cards: await ctx.openCards() }).toStrictEqual({
    effects: [['garden.sow']],
    cards: [],
  });
});

test('it lists installed operations at most once when offering several tools', async () => {
  const ctx = await setupTest();

  const before = ctx.countListings();

  await ctx.offer({ ...ctx.task, operations: ['garden.sow', 'garden.plant', 'garden.weed'] });

  expect(ctx.countListings() - before).toBeLessThanOrEqual(1);
});

test('it shares one list of installed operations across the grant and its history when trimming', async () => {
  const ctx = await setupTest();

  const before = ctx.countListings();

  await ctx.trim(ctx.task, [[1, { ...ctx.task, operations: ['garden.plant', 'garden.weed'] }]]);

  expect(ctx.countListings() - before).toBeLessThanOrEqual(1);
});

test('it grants every effect of the tools you approve', async () => {
  const ctx = await setupTest();

  await ctx.offer({ ...ctx.task, operations: ['garden.sow', 'garden.plant'] });
  await ctx.answer('approve');

  expect({
    effects: await ctx.readEffects(),
    plant: await ctx.workInTask('garden.plant'),
  }).toStrictEqual({
    effects: [['garden.sow', 'garden.plant', 'garden.dig']],
    plant: 'done',
  });
});

test('it keeps only the approved effects of the tools a task still has', async () => {
  const ctx = await setupTest();

  await ctx.offer({ ...ctx.task, operations: ['garden.sow', 'garden.plant'] });
  await ctx.answer('approve');
  await ctx.trim(ctx.task);

  expect({
    kept: await ctx.readEffects(),
    sow: await ctx.workInTask('garden.sow'),
    removed: await ctx.workInTask('garden.plant'),
  }).toStrictEqual({
    kept: [['garden.sow']],
    sow: 'done',
    removed: 'asked',
  });
});

test('it uses the operation name when the tool is gone or declares no effects', async () => {
  const ctx = await setupTest();

  await ctx.offer({ ...ctx.task, operations: ['garden.watch', 'garden.retired'] });
  await ctx.answer('approve');

  const effects = await ctx.readEffects();

  expect(effects).toStrictEqual([['garden.watch', 'garden.retired']]);
});
