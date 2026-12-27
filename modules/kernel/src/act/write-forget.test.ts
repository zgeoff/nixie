import { expect, test } from 'bun:test';
import { EVENTS_OWNER } from '@heynixie/events';
import { seedDamagedClear, seedDamagedPayload } from '@heynixie/events/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { refuse } from '../authoring/refuse.ts';
import { SendRefusedError } from '../authoring/send-refused-error.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { KERNEL_OWNER } from '../schema/kernel-owner.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { ActionResult, Edit } from '../types.ts';
import { runTestThread } from './test-utils/run-test-thread.ts';
import { waitForAbort } from './test-utils/wait-for-abort.ts';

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
    input: z.object({ eventID: z.string().nullable(), until: z.enum(['abort', 'gate']) }),
    output: z.object({ tended: z.literal(true) }),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Tend a bed.', fields: [] }),
    prepare: async (input, context) => {
      const eventID = input.eventID;

      if (eventID !== null) {
        await context.read((tx) => tx.readPayload(eventID));
      }

      tending.started.resolve(undefined);

      if (input.until === 'abort') {
        return waitForAbort(context.signal);
      }

      await tending.gate.promise;

      return null;
    },
    apply: () => Promise.resolve(done({ tended: true as const })),
  });

  // Reads the name a garden event holds, waits until the gate opens, then refuses with the name.
  const weed = kit.operation({
    description: 'Weeds the bed a garden event names.',
    input: z.object({ eventID: z.string() }),
    output: z.null(),
    refusal: z.object({ name: z.string() }),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Weed a bed.', fields: [] }),
    prepare: async (input, context) => {
      const read = await context.read((tx) => tx.readPayload(input.eventID));

      tending.started.resolve(undefined);

      await tending.gate.promise;

      return read.kind === 'present' ? z.string().parse(read.payload['name']) : read.kind;
    },
    apply: (_tx, _input, name) => Promise.resolve(refuse({ name })),
  });

  // Asks first, then waits until its call is cut off, or until the gate opens.
  const prune = kit.operation({
    description: 'Prunes a bed.',
    input: z.object({ until: z.enum(['abort', 'gate']) }),
    output: z.null(),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Prune a bed.', fields: [] }),
    prepare: async (input, context) => {
      tending.started.resolve(undefined);

      if (input.until === 'abort') {
        return waitForAbort(context.signal);
      }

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

  const clear = kit.operation({
    description: 'Clears a bed and forgets it.',
    input: z.object({ eventID: z.string(), bedID: z.string() }),
    output: z.null(),
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
    describe: async (input, tx) => {
      const read = await tx.readPayload(input.eventID);

      const name = read.kind === 'present' ? z.string().parse(read.payload['name']) : read.kind;

      return { sentence: 'Clear a bed.', fields: [{ label: 'Bed', value: name }] };
    },
    apply: async (tx, input) => {
      await tx.forget({ type: 'garden.bed', id: input.bedID });

      return done(null);
    },
  });

  const dig = kit.operation({
    description: 'Digs the bed a garden event names.',
    input: z.object({ eventID: z.string() }),
    output: z.null(),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Dig a bed.', fields: [] }),
    apply: async (tx, input) => {
      const read = await tx.readPayload(input.eventID);

      throw new Error(`no spade fits ${JSON.stringify(read)}`);
    },
  });

  const inspect = kit.operation({
    description: 'Inspects the bed a garden event names.',
    input: z.object({ eventID: z.string() }),
    output: z.null(),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Inspect a bed.', fields: [] }),
    check: async (input, tx) => {
      const read = await tx.readPayload(input.eventID);

      throw new Error(`no path leads to ${JSON.stringify(read)}`);
    },
    apply: () => Promise.resolve(done(null)),
  });

  const fence = kit.operation({
    description: 'Fences the bed a garden event names.',
    input: z.object({ eventID: z.string() }),
    output: z.null(),
    impact: async (input, tx) => {
      const read = await tx.readPayload(input.eventID);

      throw new Error(`no fence fits ${JSON.stringify(read)}`);
    },
    describe: () => ({ sentence: 'Fence a bed.', fields: [] }),
    apply: () => Promise.resolve(done(null)),
  });

  // How many more times the impact of a staking works, before it fails with the name it read.
  const staking = { impactsLeft: Number.POSITIVE_INFINITY };

  // Asks first, with a card that never opens the bed.
  const stake = kit.operation({
    description: 'Stakes the bed a garden event names.',
    input: z.object({ eventID: z.string(), stake: z.string() }),
    output: z.null(),
    impact: async (input, tx) => {
      staking.impactsLeft -= 1;

      if (staking.impactsLeft < 0) {
        const read = await tx.readPayload(input.eventID);

        throw new Error(`no stake holds ${JSON.stringify(read)}`);
      }

      return { changesData: true, undoable: true, destinations: [], widensAccess: false };
    },
    describe: (input) => ({
      sentence: 'Stake a bed.',
      fields: [{ label: 'Stake', value: input.stake, edit: { path: ['stake'], kind: 'text' } }],
    }),
    check: async (input, tx) => {
      if (input.stake === 'glass') {
        const read = await tx.readPayload(input.eventID);

        throw new Error(`glass can not hold ${JSON.stringify(read)}`);
      }

      return [];
    },
    apply: () => Promise.resolve(done(null)),
  });

  // Orders seeds for a bed, which its card names, from a shop that is busy, or that never answers.
  // Only an order from the busy shop reads the bed in its apply too.
  const buildOrder = (isShopSilent: boolean) =>
    kit.operation({
      description: 'Orders seeds for the bed a garden event names.',
      input: z.object({ eventID: z.string() }),
      output: z.null(),
      impact: () => ({
        changesData: true,
        undoable: false,
        destinations: [{ kind: 'service', id: 'seed-shop' }],
        widensAccess: false,
        uses: [],
        price: 0,
      }),
      describe: async (input, tx) => {
        const read = await tx.readPayload(input.eventID);

        const name = read.kind === 'present' ? z.string().parse(read.payload['name']) : read.kind;

        return { sentence: `Order seeds for ${name}.`, fields: [] };
      },
      apply: async (tx, input) => {
        if (!isShopSilent) {
          await tx.readPayload(input.eventID);
        }

        return tx.send({ seeds: 'peas' });
      },
      send: {
        intent: z.object({ seeds: z.string() }),
        retry: isShopSilent ? { kind: 'never' } : { kind: 'with-key', windowMs: 60_000 },
        ...(isShopSilent ? { probe: () => Promise.resolve({ kind: 'unknown' as const }) } : {}),
        attempt: () => {
          const failure = isShopSilent
            ? new Error('the shop never answered')
            : new SendRefusedError('the shop is busy', { changed: 'nothing', canClear: true });

          return Promise.reject(failure);
        },
        record: () => Promise.resolve(),
      },
    });

  const garden = kit.feature({
    operations: {
      'garden.order': buildOrder(false),
      'garden.order-unanswered': buildOrder(true),
      'garden.inspect': inspect,
      'garden.fence': fence,
      'garden.look': look,
      'garden.clear': clear,
      'garden.dig': dig,
      'garden.plant': plant,
      'garden.label': label,
      'garden.tend': tend,
      'garden.uproot': uproot,
      'garden.prune': prune,
      'garden.stake': stake,
      'garden.weed': weed,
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
  const labelling = { isDenied: false, looks: 0 };

  const testHost = await startTestHost({
    features: [garden],
    policy: (_wired, input) => {
      const held = ['garden.plant', 'garden.label', 'garden.prune', 'garden.stake'].includes(
        input.operation,
      );

      if (held && input.check.kind === 'new') {
        return Promise.resolve({
          kind: 'ask',
          reason: { text: 'ask before planting', credits: [] },
        });
      }

      if (labelling.isDenied && input.operation === 'garden.label') {
        labelling.looks += 1;

        if (labelling.looks > 1) {
          return Promise.resolve({ kind: 'deny', reason: { text: 'no labels', credits: [] } });
        }
      }

      if (pruning.isDenied && input.operation === 'garden.prune') {
        return Promise.resolve({ kind: 'deny', reason: { text: 'no pruning now', credits: [] } });
      }

      return Promise.resolve({ kind: 'allow', reason: { text: 'allowed', credits: [] } });
    },
  });

  // Moves the clock until nixie asks whether the action's send happened.
  const waitForQuestion = (actionID: string) =>
    waitFor(async () => {
      testHost.clock.advance(60_000);

      const listed = await testHost.capability().act('kernel.questions', { state: 'open' });

      expect(listed).toMatchObject({ kind: 'done', value: [{ actionID }] });
    });

  const readSendRow = (actionID: string) =>
    testHost.store.withReadTransaction((tx) =>
      KERNEL_OWNER.toTables(tx)
        .selectFrom('kernel_sends')
        .select(['state', 'attempts'])
        .where('action_id', '=', actionID)
        .executeTakeFirstOrThrow(),
    );

  return {
    ...testHost,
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
    graftCutting: (cuttingID: string, role: 'copies' | 'quotes' | 'cause') =>
      testHost.write(garden, (tx) =>
        tx.append({
          kind: 'garden.cutting-taken',
          subject: tx.newSubject('garden.cutting'),

          references: [{ role, target: { type: 'garden.cutting', id: cuttingID } }],
          payload: { name: 'graft' },
        }),
      ),
    forget: (bedID: string) =>
      testHost.write(garden, (tx) => tx.forget({ type: 'garden.bed', id: bedID })),
    dropBed: (bedID: string) =>
      testHost.write(garden, (tx) => tx.dropWords({ type: 'garden.bed', id: bedID })),
    dropCutting: (cuttingID: string) =>
      testHost.write(garden, (tx) => tx.dropWords({ type: 'garden.cutting', id: cuttingID })),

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
    readBedState: (bedID: string) =>
      testHost.read(garden, async (tx) => ({
        state: await tx.readSubjectState({ type: 'garden.bed', id: bedID }),
        isErased: await tx.readIsErased({ type: 'garden.bed', id: bedID }),
        lastForgetSeq: await tx.readLastForgetSeq(),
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
    approveLabel: async (edits: readonly Edit[] = []) => {
      const listed = await testHost.capability().act('kernel.questions', { state: 'open' });

      invariant(listed.kind === 'done', `the question list ended ${listed.kind}`);

      const question = listed.value.find((open) => open.operation === 'garden.label');

      invariant(question?.description.kind === 'drawn', 'the label waits, with a description');

      return testHost.capability().act('kernel.answer', {
        questionID: question.id,
        choice: 'approve',
        seenDescriptionVersion: question.description.version,
        edits,
      });
    },
    askToStake: async (eventID: string) => {
      const asked = await testHost.capability().act('garden.stake', { eventID, stake: 'bamboo' });

      invariant(asked.kind === 'asked', `the staking ended ${asked.kind}`);
    },
    approveStake: async (edits: readonly Edit[], impactsLeft: number) => {
      const listed = await testHost.capability().act('kernel.questions', { state: 'open' });

      invariant(listed.kind === 'done', `the question list ended ${listed.kind}`);

      const question = listed.value.find((open) => open.operation === 'garden.stake');

      invariant(question?.description.kind === 'drawn', 'the staking waits, with a description');

      staking.impactsLeft = impactsLeft;

      const answered = await testHost.capability().act('kernel.answer', {
        questionID: question.id,
        choice: 'approve',
        seenDescriptionVersion: question.description.version,
        edits,
      });

      invariant(
        answered.kind === 'done' && answered.value.kind === 'not-run',
        `the answer ended ${JSON.stringify(answered)}`,
      );
    },
    readSummaries: async (operation: string) => {
      const page = await testHost.capability().act('kernel.activity', {});

      invariant(page.kind === 'done', `the activity read ended ${page.kind}`);

      return page.value.records
        .filter((record) => record.operation === operation)
        .map((record) => record.summary);
    },
    openGate: () => {
      tending.gate.resolve(undefined);
    },

    // Denies a label at the commit of its approval, once the rules let the approval through.
    denyLabelAtCommit: () => {
      labelling.isDenied = true;
    },
    readWords: async () => {
      const kinds = [
        'kernel.action-started',
        'kernel.action-edited',
        'kernel.action-described',
        'kernel.action-settled',
      ];

      const kept = await Promise.all(kinds.map((kind) => testHost.readKindPayloads(kind)));

      return JSON.stringify(kept);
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
    order: async (eventID: string) => {
      const sent = await testHost.capability().act('garden.order', { eventID });

      invariant(sent.kind === 'sending', `the order ended ${sent.kind}`);

      // The first attempt is over, so the send waits for its next one.
      await waitFor(async () => {
        const row = await readSendRow(sent.actionID);

        expect(row).toStrictEqual({ state: 'queued', attempts: 1 });
      });

      return sent.actionID;
    },

    // An order that no answer came to, and that the shop could not say more about when asked.
    orderUnanswered: async (eventID: string) => {
      const sent = await testHost.capability().act('garden.order-unanswered', { eventID });

      invariant(sent.kind === 'sending', `the order ended ${sent.kind}`);

      await waitForQuestion(sent.actionID);

      return sent.actionID;
    },

    // Has the one open question's order sent again, until nixie asks about it again.
    retryUnanswered: async (actionID: string) => {
      const listed = await testHost.capability().act('kernel.questions', { state: 'open' });

      invariant(listed.kind === 'done', `the question list ended ${listed.kind}`);

      const [question] = listed.value;

      invariant(question?.description.kind === 'drawn', 'the order waits, with a description');

      const answered = await testHost.capability().act('kernel.answer', {
        questionID: question.id,
        choice: 'retry',
        seenDescriptionVersion: question.description.version,
      });

      invariant(answered.kind === 'done', `the answer ended ${answered.kind}`);

      await waitForQuestion(actionID);
    },
    readEventID: async (kind: string) => {
      const row = await testHost.store.withReadTransaction((tx) =>
        EVENTS_OWNER.toTables(tx)
          .selectFrom('events_log')
          .select('event_id')
          .where('kind', '=', kind)
          .executeTakeFirstOrThrow(),
      );

      return row.event_id;
    },
    readSendState: async (actionID: string) => {
      const row = await readSendRow(actionID);

      return row.state;
    },
    readOpenQuestions: async () => {
      const listed = await testHost.capability().act('kernel.questions', { state: 'open' });

      invariant(listed.kind === 'done', `the question list ended ${listed.kind}`);

      return listed.value.map((question) => ({
        actionID: question.actionID,
        description: question.description.kind,
        probes:
          question.reason.kind === 'unknown-send'
            ? question.reason.probes.map((probe) => probe.found)
            : [],
      }));
    },
    readQuestionStates: async (actionID: string) => {
      const rows = await testHost.store.withReadTransaction((tx) =>
        KERNEL_OWNER.toTables(tx)
          .selectFrom('kernel_questions')
          .select('state')
          .where('action_id', '=', actionID)
          .orderBy('raised_at_ms')
          .orderBy('question_id')
          .execute(),
      );

      return rows.map((row) => row.state).toSorted();
    },
    askToLabel: async (eventID: string) => {
      const asked = await testHost.capability().act('garden.label', { eventID, label: 'shade' });

      return asked.kind === 'asked' ? asked.actionID : asked.kind;
    },
    readStartedEventID: async (actionID: string) => {
      const row = await testHost.store.withReadTransaction((tx) =>
        KERNEL_OWNER.toTables(tx)
          .selectFrom('kernel_actions')
          .select('started_event_id')
          .where('action_id', '=', actionID)
          .executeTakeFirstOrThrow(),
      );

      return row.started_event_id;
    },
    readQuestions: async (state: 'open' | 'withdrawn') => {
      const listed = await testHost.capability().act('kernel.questions', { state });

      return listed.kind === 'done' ? listed.value : listed.kind;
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
  const bed = await ctx.readBedState(planted.subject.id);

  expect({ result, state: bed.state }).toStrictEqual({
    result: {
      erasedEvents: 1,
    },
    state: 'erased',
  });
});

test('#forget leaves imported history and copies alone', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');
  const original = await ctx.plantBed('south');
  const cutting = await ctx.takeCutting(planted.subject.id, [original.eventID]);
  const result = await ctx.forget(planted.subject.id);
  const kinds = await ctx.readPayloadKinds([planted.eventID, cutting.eventID, original.eventID]);

  expect({ result, kinds }).toStrictEqual({
    result: { erasedEvents: 1 },
    kinds: ['erased', 'present', 'present'],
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

test('#forget aborts the prepare of an action whose cause holds the forgotten subject, and the action ends failed', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');

  const tending = ctx
    .inBed(planted.subject.id)
    .act('garden.tend', { eventID: null, until: 'abort' });

  await ctx.tendingStarted;

  await ctx.forget(planted.subject.id);

  const result = await tending;
  const activity = await ctx.readResults('garden.tend');

  expect({ result, activity }).toStrictEqual({
    result: {
      kind: 'failed',
      actionID: expect.any(String),
      reason: 'A forget came during this action, so nixie kept nothing from it.',
    },
    activity: ['failed'],
  });
});

test('#forget aborts the prepare of an approved action whose cause holds the forgotten subject, and the action ends failed', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');

  await ctx.inBed(planted.subject.id).act('garden.prune', { until: 'abort' });

  const answering = ctx.approvePrune();

  await ctx.tendingStarted;

  await ctx.forget(planted.subject.id);

  const answered = await answering;

  expect(answered).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: {
      kind: 'answered',
      result: {
        kind: 'failed',
        actionID: expect.any(String),
        reason: 'A forget came during this action, so nixie kept nothing from it.',
      },
    },
    sources: expect.any(Array),
  });
});

test('#forget keeps no result of an approved action whose cause holds the subject, when the forget commits between its prepare and its commit', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');

  await ctx.inBed(planted.subject.id).act('garden.prune', { until: 'gate' });

  const answering = ctx.approvePrune();

  await ctx.tendingStarted;

  const forgetting = ctx.forget(planted.subject.id);

  ctx.openGate();

  await forgetting;

  const answered = await answering;

  expect(answered).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: {
      kind: 'answered',
      result: {
        kind: 'failed',
        actionID: expect.any(String),
        reason: 'A forget came during this action, so nixie kept nothing from it.',
      },
    },
    sources: expect.any(Array),
  });
});

test('#forget fails an approved action whose cause holds the subject, when the rules deny its commit after the forget', async () => {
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
        kind: 'failed',
        actionID: expect.any(String),
        reason: 'A forget came during this action, so nixie kept nothing from it.',
      },
    },
    sources: expect.any(Array),
  });
});

test('#forget fails an action whose cause holds the subject, when its commit reports a use its work was not given after the forget', async () => {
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
    kind: 'failed',
    actionID: expect.any(String),
    reason: 'A forget came during this action, so nixie kept nothing from it.',
  });

  expect(ctx.readWasWateringAbortedAtReturn()).toBe(false);
});

test('#forget leaves running the prepare of an action whose cause holds another subject, and changes nothing but what it erases', async () => {
  const ctx = await setupTest();
  const north = await ctx.plantBed('north');
  const south = await ctx.plantBed('south');

  const tending = ctx.inBed(south.subject.id).act('garden.tend', { eventID: null, until: 'gate' });

  await ctx.tendingStarted;

  const forgotten = await ctx.forget(north.subject.id);

  ctx.openGate();

  const result = await tending;

  expect({ forgotten, result }).toStrictEqual({
    forgotten: { erasedEvents: 1 },
    result: { kind: 'done', actionID: expect.any(String), value: { tended: true }, sources: [] },
  });
});

test('#forget records no stop, so a new action in the cause it aborted runs', async () => {
  const ctx = await setupTest();
  const north = await ctx.plantBed('north');
  const south = await ctx.plantBed('south');

  const bed = ctx.inBed(north.subject.id);
  const tending = bed.act('garden.tend', { eventID: null, until: 'abort' });

  await ctx.tendingStarted;

  await ctx.forget(north.subject.id);

  await tending;

  const result = await bed.act('garden.look', { eventID: south.eventID });

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { name: 'south' },
    sources: [south.subject],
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

test('#forget records no stop, so a thread that hears its action failed steps again', async () => {
  const ctx = await setupTest();
  const north = await ctx.plantBed('north');
  const south = await ctx.plantBed('south');

  const bed = ctx.inBed(north.subject.id);

  const thread = runTestThread([
    () => bed.act('garden.tend', { eventID: null, until: 'abort' }),
    () => bed.act('garden.look', { eventID: south.eventID }),
  ]);

  await ctx.tendingStarted;

  await ctx.forget(north.subject.id);

  const heard = await thread;

  expect(heard).toStrictEqual(['failed', 'done']);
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

test('#forget keeps the result of an action that an erased one caused and that never read it', async () => {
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
    ...(await ctx.readBedState(planted.subject.id)),
    result: keptResult?.kind,
    kinds: await ctx.readPayloadKinds([planted.eventID, cutting.eventID]),
  };

  const forgotten = await ctx.forget(planted.subject.id);
  const goneResult = await ctx.readSettledPayload(looked);

  const afterForget = {
    ...(await ctx.readBedState(planted.subject.id)),
    result: goneResult?.kind,
    kinds: await ctx.readPayloadKinds([planted.eventID, cutting.eventID]),
  };

  expect({ dropped, afterDrop, forgotten, afterForget }).toStrictEqual({
    dropped: 1,
    afterDrop: {
      state: 'present',
      isErased: false,
      lastForgetSeq: 0,
      result: 'present',
      kinds: ['erased', 'present'],
    },
    forgotten: { erasedEvents: 1 },
    afterForget: {
      state: 'erased',
      isErased: true,
      lastForgetSeq: expect.any(Number),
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
