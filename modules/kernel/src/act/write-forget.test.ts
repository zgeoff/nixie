import { expect, test } from 'bun:test';
import { seedDamagedClear, seedDamagedPayload, seedHistory } from '@heynixie/events/test-utils';
import type { HistoryRecord } from '@heynixie/events/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { createTestIDs } from '../test-utils/create-test-ids.ts';
import { openTestKeyRing } from '../test-utils/open-test-key-ring.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { ActionResult } from '../types.ts';

async function setupTest() {
  const kit = defineFeature<Record<string, never>>()({
    name: 'garden',
    subjects: {
      bed: { shortIDPrefix: 'bed', forget: 'plain' },
      cutting: { shortIDPrefix: 'cut', forget: 'plain' },
    },
    migrations: [],
  });

  const look = kit.operation({
    description: 'Reads the name a garden event holds.',
    input: z.object({ eventID: z.string() }),
    output: z.object({ name: z.string() }),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Read a name.', fields: [] }),
    apply: async (tx, input) => {
      const read = await tx.readPayload(input.eventID);

      return done({
        name: read.kind === 'present' ? z.string().parse(read.payload['name']) : read.kind,
      });
    },
  });

  const plant = kit.operation({
    description: 'Plants seeds in a bed.',
    input: z.object({ seeds: z.string() }),
    output: z.object({ seeds: z.string() }),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => ({ sentence: `Plant ${input.seeds}.`, fields: [] }),
    apply: (_tx, input) => Promise.resolve(done({ seeds: input.seeds })),
  });

  const label = kit.operation({
    description: 'Labels the bed a garden event names.',
    input: z.object({ eventID: z.string(), label: z.string() }),
    output: z.object({ label: z.string() }),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: async (input, tx) => {
      const read = await tx.readPayload(input.eventID);

      const name = read.kind === 'present' ? z.string().parse(read.payload['name']) : read.kind;

      return {
        sentence: `Label ${name} as ${input.label}.`,
        fields: [{ label: 'Label', value: input.label, edit: { path: ['label'], kind: 'text' } }],
      };
    },
    apply: (_tx, input) => Promise.resolve(done({ label: input.label })),
  });

  const tending = {
    started: Promise.withResolvers<undefined>(),
    gate: Promise.withResolvers<undefined>(),
  };

  // Reads the event it names, if any, then waits until its call is cut off, or until the gate
  // opens.
  const tend = kit.operation({
    description: 'Tends a bed.',
    input: z.object({ eventID: z.string().nullable(), until: z.literal('gate') }),
    output: z.object({ tended: z.literal(true) }),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Tend a bed.', fields: [] }),
    prepare: async (input, context) => {
      const eventID = input.eventID;

      if (eventID !== null) {
        await context.read((tx) => tx.readPayload(eventID));
      }

      tending.started.resolve(undefined);

      await tending.gate.promise;

      return null;
    },
    apply: () => Promise.resolve(done({ tended: true as const })),
  });

  // Asks first, then waits until its call is cut off, or until the gate opens.
  const prune = kit.operation({
    description: 'Prunes a bed.',
    input: z.object({ until: z.literal('gate') }),
    output: z.null(),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Prune a bed.', fields: [] }),
    prepare: async () => {
      tending.started.resolve(undefined);

      await tending.gate.promise;

      return null;
    },
    apply: () => Promise.resolve(done(null)),
  });

  // The beds a watering reports it uses, which a test can change while the prepare waits, and
  // whether the prepare's call was already cut off when the prepare returned.
  const watering: { bedIDs: string[]; wasAbortedAtReturn: boolean | null } = {
    bedIDs: [],
    wasAbortedAtReturn: null,
  };

  // Reports the beds it uses, then waits until the gate opens.
  const water = kit.operation({
    description: 'Waters the beds it names.',
    input: z.object({}),
    output: z.null(),
    impact: () => ({
      changesData: false,
      undoable: true,
      destinations: [],
      widensAccess: false,
      uses: watering.bedIDs.map((id) => ({ type: 'garden.bed', id })),
    }),
    describe: () => ({ sentence: 'Water the beds.', fields: [] }),
    prepare: async (_input, context) => {
      tending.started.resolve(undefined);

      await tending.gate.promise;

      watering.wasAbortedAtReturn = context.signal.aborted;

      return null;
    },
    apply: () => Promise.resolve(done(null)),
  });

  const uproot = kit.operation({
    description: 'Uproots a bed and forgets it.',
    input: z.object({ bedID: z.string() }),
    output: z.object({ erasedEvents: z.int() }),
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Uproot a bed.', fields: [] }),
    apply: async (tx, input) => {
      const forgotten = await tx.forget({ type: 'garden.bed', id: input.bedID });

      return done({ erasedEvents: forgotten.erasedEvents });
    },
  });

  const garden = kit.feature({
    operations: {
      'garden.look': look,
      'garden.plant': plant,
      'garden.label': label,
      'garden.tend': tend,
      'garden.uproot': uproot,
      'garden.prune': prune,
      'garden.water': water,
    },
    projections: [
      kit.projection({
        name: 'names',
        version: 1,
        kinds: ['garden.named', 'garden.cutting-taken'],
        reset: () => Promise.resolve(),
        apply: () => Promise.resolve(),
        forget: () => Promise.resolve(),
      }),
    ],
  });

  // Once set, the rules deny a prune's later checks, such as the commit of its approval.
  const pruning = { isDenied: false };
  const ids = createTestIDs();

  let testHost = await startTestHost({
    ids,
    features: [garden],
    policy: (_wired, input) => {
      const held = ['garden.plant', 'garden.label', 'garden.prune'].includes(input.operation);

      if (held && input.check.kind === 'new') {
        return Promise.resolve({
          kind: 'ask',
          reason: { text: 'ask before planting', credits: [] },
        });
      }

      if (pruning.isDenied && input.operation === 'garden.prune') {
        return Promise.resolve({ kind: 'deny', reason: { text: 'no pruning now', credits: [] } });
      }

      return Promise.resolve({ kind: 'allow', reason: { text: 'allowed', credits: [] } });
    },
  });

  return {
    ...testHost,
    restartWithHistory: async (records: readonly HistoryRecord[]) => {
      await testHost.store.withWriteTransaction((tx) =>
        seedHistory(tx, { keyRing: openTestKeyRing(), ids }, records),
      );

      testHost = await testHost.restart();

      return testHost;
    },
    plantBed: (name: string, copiedBedIDs: readonly string[] = []) =>
      testHost.write(garden, (tx) =>
        tx.append({
          kind: 'garden.named',
          subject: tx.newSubject('garden.bed'),
          references: copiedBedIDs
            .map((id) => ({ type: 'garden.bed', id }))
            .map((target) => ({ role: 'copies', target })),
          payload: { name },
        }),
      ),
    addToBed: (bedID: string, name: string, copiedBedIDs: readonly string[]) =>
      testHost.write(garden, (tx) =>
        tx.append({
          kind: 'garden.named',
          subject: { type: 'garden.bed', id: bedID },
          references: copiedBedIDs
            .map((id) => ({ type: 'garden.bed', id }))
            .map((target) => ({ role: 'copies', target })),
          payload: { name },
        }),
      ),
    takeCutting: (bedID: string, copiedFrom: readonly string[]) =>
      testHost.write(garden, (tx) =>
        tx.append({
          kind: 'garden.cutting-taken',
          subject: tx.newSubject('garden.cutting'),

          references: [
            { role: 'copies', target: { type: 'garden.bed', id: bedID } },
            ...copiedFrom.map((eventID) => ({
              role: 'copied-from',
              target: { type: 'event', id: eventID },
            })),
          ],
          payload: { name: 'cutting' },
        }),
      ),
    forget: (bedID: string) =>
      testHost.write(garden, (tx) => tx.forget({ type: 'garden.bed', id: bedID })),
    dropBed: (bedID: string) =>
      testHost.write(garden, (tx) => tx.dropWords({ type: 'garden.bed', id: bedID })),

    // A cutting that repeats what the action returned.
    keepResult: (result: ActionResult, role: 'copies' | 'quotes') => {
      invariant('actionID' in result, 'only a recorded action has a result to keep');

      return testHost.write(garden, (tx) =>
        tx.append({
          kind: 'garden.cutting-taken',
          subject: tx.newSubject('garden.cutting'),

          references: [{ role, target: { type: 'kernel.action', id: result.actionID } }],
          payload: { name: 'cutting' },
        }),
      );
    },
    readHeadSeq: () => testHost.read(garden, (tx) => tx.readHeadSeq()),
    readBedState: (bedID: string, eventID: string) =>
      testHost.read(garden, async (tx) => ({
        state: await tx.readSubjectState({ type: 'garden.bed', id: bedID }),
        isErased: await tx.readIsErased({ type: 'garden.bed', id: bedID }),
        payload: await tx.readPayload(eventID),
      })),
    forgetThenFail: (bedID: string) =>
      testHost.write(garden, async (tx) => {
        await tx.forget({ type: 'garden.bed', id: bedID });

        throw new Error('the port failed after the forget');
      }),
    inBed: (bedID: string) =>
      testHost.capability(undefined, { cause: [{ type: 'garden.bed', id: bedID }] }),
    afterAction: (actionID: string) =>
      testHost.capability(undefined, { cause: [{ type: 'kernel.action', id: actionID }] }),
    tendingStarted: tending.started.promise,
    readSettledPayload: async (result: ActionResult) => {
      invariant('actionID' in result, 'only a recorded action has records');

      const payloads = await testHost.readActionPayloads(result.actionID);

      return payloads.settled;
    },
    readResults: async (operation: string) => {
      const page = await testHost.capability().act('kernel.activity', {});

      invariant(page.kind === 'done', `the activity read ended ${page.kind}`);

      return page.value.records
        .filter((record) => record.operation === operation)
        .map((record) => record.result);
    },
    approvePrune: async () => {
      const listed = await testHost.capability().act('kernel.questions', { state: 'open' });

      invariant(listed.kind === 'done', `the question list ended ${listed.kind}`);

      const question = listed.value.find((open) => open.operation === 'garden.prune');

      invariant(question?.description.kind === 'drawn', 'the prune waits, with a description');

      return testHost.capability().act('kernel.answer', {
        questionID: question.id,
        choice: 'approve',
        seenDescriptionVersion: question.description.version,
      });
    },
    openGate: () => {
      tending.gate.resolve(undefined);
    },

    denyPruning: () => {
      pruning.isDenied = true;
    },
    waterOnlyIn: (bedID: string) =>
      testHost
        .capability(undefined, { cause: [{ type: 'garden.bed', id: bedID }] })
        .narrowByName(['garden.water'], [], [{ type: 'garden.bed', in: [bedID] }])
        .actByName('garden.water', {}),
    reportWateringOf: (bedID: string) => {
      watering.bedIDs.push(bedID);
    },
    readWasWateringAbortedAtReturn: () => watering.wasAbortedAtReturn,
    readPayloadKinds: (eventIDs: readonly string[]) =>
      testHost.read(garden, async (tx) => {
        const kinds: string[] = [];

        for (const eventID of eventIDs) {
          const read = await tx.readPayload(eventID);

          kinds.push(read.kind);
        }

        return kinds;
      }),
    askToPlant: (bedID: string) =>
      testHost
        .capability(undefined, { cause: [{ type: 'garden.bed', id: bedID }] })
        .act('garden.plant', { seeds: 'carrots' }),
    askToLabel: async (eventID: string) => {
      const asked = await testHost.capability().act('garden.label', { eventID, label: 'shade' });

      return asked.kind === 'asked' ? asked.actionID : asked.kind;
    },
    readQuestionIDs: async (state: 'open' | 'withdrawn') => {
      const listed = await testHost.capability().act('kernel.questions', { state });

      return listed.kind === 'done' ? listed.value.map((question) => question.id) : listed.kind;
    },
    look: (eventID: string, count: number) =>
      testHost.capability().act('garden.look', { eventID }, { once: `thread-1/look-${count}` }),
  };
}

test('#forget erases each event of the subject and leaves each copy', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');
  const cutting = await ctx.takeCutting(planted.subject.id, []);
  const result = await ctx.forget(planted.subject.id);
  const kinds = await ctx.readPayloadKinds([planted.eventID, cutting.eventID]);

  expect({ result, kinds }).toStrictEqual({
    result: { erasedEvents: 1 },
    kinds: ['erased', 'present'],
  });
});

test.each([
  { damaged: 'words', seed: seedDamagedPayload },
  { damaged: 'clear fields', seed: seedDamagedClear },
])('#forget erases a subject whose event has damaged $damaged, and leaves copies', async (row) => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');
  const renamed = await ctx.addToBed(planted.subject.id, 'north corner', []);
  const cutting = await ctx.takeCutting(planted.subject.id, []);

  await row.seed(ctx.store, renamed.eventID);

  const result = await ctx.forget(planted.subject.id);
  const kinds = await ctx.readPayloadKinds([planted.eventID, renamed.eventID, cutting.eventID]);

  expect({ result, kinds }).toStrictEqual({
    result: {
      erasedEvents: 2,
    },
    kinds: ['erased', 'erased', 'present'],
  });
});

test('#forget takes over a subject whose dropped event has damaged clear fields', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');

  await ctx.dropBed(planted.subject.id);

  await seedDamagedClear(ctx.store, planted.eventID);

  const result = await ctx.forget(planted.subject.id);
  const bed = await ctx.readBedState(planted.subject.id, planted.eventID);

  expect({ result, state: bed.state }).toStrictEqual({
    result: {
      erasedEvents: 1,
    },
    state: 'erased',
  });
});

test('#forget leaves an imported event and a native copy of it when forgetting another bed', async () => {
  const ctx = await setupTest();

  const restarted = await ctx.restartWithHistory([
    {
      eventID: 'old-name',
      atMs: 0,
      actorID: 'owner',
      kind: 'garden.named',
      subject: { type: 'garden.bed', id: 'south' },
      content: { kind: 'present', payload: { name: 'south' } },
    },
  ]);

  const planted = await ctx.plantBed('north');
  const cutting = await ctx.takeCutting(planted.subject.id, ['old-name']);
  const result = await ctx.forget(planted.subject.id);
  const events = await restarted.readOpenedLog();

  expect({
    result,
    garden: events
      .map((event) => event.envelope)
      .filter((event) => event.kind.startsWith('garden.'))
      .map((event) => [event.eventID, event.origin, event.payload.kind]),
  }).toStrictEqual({
    result: { erasedEvents: 1 },
    garden: [
      ['old-name', 'imported', 'present'],
      [planted.eventID, 'native', 'erased'],
      [cutting.eventID, 'native', 'present'],
    ],
  });
});

test('#forget leaves open a question whose cause names another subject', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');
  const other = await ctx.plantBed('south');
  const asked = await ctx.askToPlant(planted.subject.id);

  await ctx.forget(other.subject.id);

  const open = await ctx.readQuestionIDs('open');

  expect({ asked: asked.kind, open }).toStrictEqual({ asked: 'asked', open: [expect.any(String)] });
});

test('#forget lets an approved action finish after its cause was forgotten', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');

  await ctx.inBed(planted.subject.id).act('garden.prune', { until: 'gate' });

  const answering = ctx.approvePrune();

  await ctx.tendingStarted;

  const forgetting = ctx.forget(planted.subject.id);

  ctx.openGate();

  await forgetting;

  const answered = await answering;

  expect(answered).toMatchObject({
    kind: 'done',
    value: { kind: 'answered', result: { kind: 'done' } },
  });
});

test('#forget leaves a denial at commit in force', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');

  await ctx.inBed(planted.subject.id).act('garden.prune', { until: 'gate' });

  const answering = ctx.approvePrune();

  await ctx.tendingStarted;

  const forgetting = ctx.forget(planted.subject.id);

  ctx.denyPruning();
  ctx.openGate();

  await forgetting;

  const answered = await answering;

  expect(answered).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: {
      kind: 'answered',
      result: {
        kind: 'denied',
        actionID: expect.any(String),
        reason: { credits: [], text: 'no pruning now' },
      },
    },
    sources: expect.any(Array),
  });
});

test('#forget leaves the limits on a running action in force', async () => {
  const ctx = await setupTest();
  const north = await ctx.plantBed('north');
  const south = await ctx.plantBed('south');

  const watering = ctx.waterOnlyIn(north.subject.id);

  await ctx.tendingStarted;

  ctx.reportWateringOf(south.subject.id);
  ctx.openGate();

  await ctx.forget(north.subject.id);

  const watered = await watering;

  expect(watered).toStrictEqual({
    kind: 'denied',
    actionID: expect.any(String),
    reason: { credits: [], text: 'this work was not given that garden.bed' },
  });

  expect(ctx.readWasWateringAbortedAtReturn()).toBe(false);
});

test('#forget lets a running action finish even when its cause names the item', async () => {
  const ctx = await setupTest();
  const north = await ctx.plantBed('north');

  const tending = ctx.inBed(north.subject.id).act('garden.tend', { eventID: null, until: 'gate' });

  await ctx.tendingStarted;

  const forgotten = await ctx.forget(north.subject.id);

  ctx.openGate();

  const result = await tending;

  expect({ forgotten, result }).toStrictEqual({
    forgotten: { erasedEvents: 1 },
    result: { kind: 'done', actionID: expect.any(String), value: { tended: true }, sources: [] },
  });
});

test('#forget in a write transaction that rolls back aborts nothing', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');

  const tending = ctx
    .inBed(planted.subject.id)
    .act('garden.tend', { eventID: null, until: 'gate' });

  await ctx.tendingStarted;

  await Promise.allSettled([ctx.forgetThenFail(planted.subject.id)]);

  ctx.openGate();

  const result = await tending;

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { tended: true },
    sources: [],
  });
});

test('#forget leaves the action that runs it to finish its own apply', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');

  const result = await ctx
    .inBed(planted.subject.id)
    .act('garden.uproot', { bedID: planted.subject.id });

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { erasedEvents: 1 },
    sources: [],
    changed: expect.any(String),
  });
});

test('#forget keeps the result of an action whose cause read the forgotten item', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');
  const looked = await ctx.capability().act('garden.look', { eventID: planted.eventID });

  invariant(looked.kind === 'done', `the look ended ${looked.kind}`);

  ctx.openGate();

  const tended = await ctx
    .afterAction(looked.actionID)
    .act('garden.tend', { eventID: null, until: 'gate' });

  await ctx.forget(planted.subject.id);

  const settled = await ctx.readSettledPayload(tended);

  expect(settled).toStrictEqual({
    kind: 'present',
    payload: {
      result: {
        kind: 'done',
        actionID: expect.any(String),
        value: { tended: true },
        sources: [],
      },
    },
  });
});

test("it keeps the result of an action that read only another action's result", async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');
  const looked = await ctx.look(planted.eventID, 0);
  const message = await ctx.keepResult(looked, 'copies');
  const reader = await ctx.look(message.eventID, 1);

  await ctx.forget(planted.subject.id);

  const first = await ctx.readSettledPayload(looked);
  const second = await ctx.readSettledPayload(reader);

  expect({ first: first?.kind, second: second?.kind }).toStrictEqual({
    first: 'present',
    second: 'present',
  });
});

test('#dropWords erases the words and keeps the result that read them, even after a forget', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');
  const cutting = await ctx.takeCutting(planted.subject.id, []);
  const looked = await ctx.look(planted.eventID, 0);
  const dropped = await ctx.dropBed(planted.subject.id);
  const keptResult = await ctx.readSettledPayload(looked);

  const afterDrop = {
    ...(await ctx.readBedState(planted.subject.id, planted.eventID)),
    result: keptResult?.kind,
    kinds: await ctx.readPayloadKinds([planted.eventID, cutting.eventID]),
  };

  const forgotten = await ctx.forget(planted.subject.id);
  const goneResult = await ctx.readSettledPayload(looked);

  const afterForget = {
    ...(await ctx.readBedState(planted.subject.id, planted.eventID)),
    result: goneResult?.kind,
    kinds: await ctx.readPayloadKinds([planted.eventID, cutting.eventID]),
  };

  expect({ dropped, afterDrop, forgotten, afterForget }).toStrictEqual({
    dropped: 1,
    afterDrop: {
      state: 'present',
      isErased: false,
      payload: { kind: 'erased', why: 'dropped' },
      result: 'present',
      kinds: ['erased', 'present'],
    },
    forgotten: { erasedEvents: 1 },
    afterForget: {
      state: 'erased',
      isErased: true,
      payload: { kind: 'erased', why: 'forget' },
      result: 'present',
      kinds: ['erased', 'present'],
    },
  });
});

test('#dropWords leaves a damaged record alone', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');

  await seedDamagedPayload(ctx.store, planted.eventID);

  const dropped = await ctx.dropBed(planted.subject.id);

  expect({ dropped, kinds: await ctx.readPayloadKinds([planted.eventID]) }).toStrictEqual({
    dropped: 0,
    kinds: ['damaged'],
  });
});

test('#forget writes nothing the second time, when a question remains open', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');

  await ctx.look(planted.eventID, 0);
  await ctx.askToLabel(planted.eventID);
  await ctx.forget(planted.subject.id);

  const before = await ctx.readHeadSeq();
  const again = await ctx.forget(planted.subject.id);

  expect({ again, wrote: (await ctx.readHeadSeq()) - before }).toStrictEqual({
    again: { erasedEvents: 0 },
    wrote: 0,
  });
});

test('it runs one forget once when two retries of it run at the same time', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');

  const subject = { type: 'garden.bed', id: planted.subject.id };
  const owner = ctx.capability();

  const [first, second] = await Promise.all([
    owner.act('kernel.forget', { subject }, { once: 'forget-north' }),
    owner.act('kernel.forget', { subject }, { once: 'forget-north' }),
  ]);

  const results = await ctx.readResults('kernel.forget');

  expect({ second, results }).toStrictEqual({ second: first, results: ['done'] });
});

test('#forget leaves the input and result of an action that opened the subject', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');
  const looked = await ctx.look(planted.eventID, 0);

  invariant('actionID' in looked, 'the look is recorded');

  await ctx.forget(planted.subject.id);

  const payloads = await ctx.readActionPayloads(looked.actionID);

  expect({ started: payloads.started?.kind, settled: payloads.settled?.kind }).toStrictEqual({
    started: 'present',
    settled: 'present',
  });
});

test('#forget keeps both quotations and copies of a result', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');
  const looked = await ctx.look(planted.eventID, 0);
  const quoted = await ctx.keepResult(looked, 'quotes');
  const kept = await ctx.keepResult(looked, 'copies');

  await ctx.forget(planted.subject.id);

  const kinds = await ctx.readPayloadKinds([quoted.eventID, kept.eventID]);

  expect(kinds).toStrictEqual(['present', 'present']);
});
