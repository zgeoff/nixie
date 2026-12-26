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
import { forgetAndReadTraces } from '../test-utils/forget-and-read-traces.ts';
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
          copies: copiedBedIDs.map((id) => ({ type: 'garden.bed', id })),
          payload: { name },
        }),
      ),
    addToBed: (bedID: string, name: string, copiedBedIDs: readonly string[]) =>
      testHost.write(garden, (tx) =>
        tx.append({
          kind: 'garden.named',
          subject: { type: 'garden.bed', id: bedID },
          copies: copiedBedIDs.map((id) => ({ type: 'garden.bed', id })),
          payload: { name },
        }),
      ),
    takeCutting: (bedID: string, copiedFrom: readonly string[]) =>
      testHost.write(garden, (tx) =>
        tx.append({
          kind: 'garden.cutting-taken',
          subject: tx.newSubject('garden.cutting'),
          copies: [{ type: 'garden.bed', id: bedID }],
          references: copiedFrom.map((eventID) => ({
            role: 'copied-from',
            target: { type: 'event', id: eventID },
          })),
          payload: { name: 'cutting' },
        }),
      ),
    graftCutting: (cuttingID: string, role: 'copies' | 'quotes' | 'cause') =>
      testHost.write(garden, (tx) =>
        tx.append({
          kind: 'garden.cutting-taken',
          subject: tx.newSubject('garden.cutting'),
          copies: role === 'copies' ? [{ type: 'garden.cutting', id: cuttingID }] : [],
          references:
            role === 'copies' ? [] : [{ role, target: { type: 'garden.cutting', id: cuttingID } }],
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
          copies: role === 'copies' ? [{ type: 'kernel.action', id: result.actionID }] : [],
          references:
            role === 'copies'
              ? []
              : [{ role, target: { type: 'kernel.action', id: result.actionID } }],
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

test('#forget erases each event of the subject and each event that copies it', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');
  const cutting = await ctx.takeCutting(planted.subject.id, []);
  const result = await ctx.forget(planted.subject.id);
  const kinds = await ctx.readPayloadKinds([planted.eventID, cutting.eventID]);

  expect({ result, kinds }).toStrictEqual({
    result: { erasedEvents: 2, erasedResults: 0, withdrawnQuestions: 0, abandonedSends: 0 },
    kinds: ['erased', 'erased'],
  });
});

test.each([
  { damaged: 'words', seed: seedDamagedPayload, told: {} },
  { damaged: 'clear fields', seed: seedDamagedClear, told: { mayLeaveQuotes: true } },
])('#forget erases a subject whose event has damaged $damaged, and what copies it', async (row) => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');
  const renamed = await ctx.addToBed(planted.subject.id, 'north corner', []);
  const cutting = await ctx.takeCutting(planted.subject.id, []);

  await row.seed(ctx.store, renamed.eventID);

  const result = await ctx.forget(planted.subject.id);
  const kinds = await ctx.readPayloadKinds([planted.eventID, renamed.eventID, cutting.eventID]);

  expect({ result, kinds }).toStrictEqual({
    result: {
      erasedEvents: 3,
      erasedResults: 0,
      withdrawnQuestions: 0,
      abandonedSends: 0,
      ...row.told,
    },
    kinds: ['erased', 'erased', 'erased'],
  });
});

test.each([
  { damaged: 'words', seed: seedDamagedPayload, started: 'damaged' },
  { damaged: 'clear fields', seed: seedDamagedClear, started: 'present' },
])(
  '#forget withdraws a question that quotes the subject when its action has damaged $damaged',
  async (row) => {
    const ctx = await setupTest();
    const planted = await ctx.plantBed('north');
    const actionID = await ctx.askToLabel(planted.eventID);
    const startedEventID = await ctx.readStartedEventID(actionID);

    await row.seed(ctx.store, startedEventID);

    const result = await ctx.forget(planted.subject.id);
    const kinds = await ctx.readPayloadKinds([planted.eventID]);
    const payloads = await ctx.readActionPayloads(actionID);
    const questions = await ctx.readQuestionStates(actionID);

    expect({ result, kinds, started: payloads.started?.kind, questions }).toStrictEqual({
      result: {
        erasedEvents: expect.any(Number),
        erasedResults: 1,
        withdrawnQuestions: 1,
        abandonedSends: 0,
      },
      kinds: ['erased'],
      started: row.started,
      questions: ['withdrawn'],
    });
  },
);

test.each([
  { damaged: 'words', seed: seedDamagedPayload },
  { damaged: 'clear fields', seed: seedDamagedClear },
])('#forget leaves the question of an unrelated action with damaged $damaged open', async (row) => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');
  const other = await ctx.plantBed('south');
  const actionID = await ctx.askToLabel(other.eventID);
  const startedEventID = await ctx.readStartedEventID(actionID);

  await row.seed(ctx.store, startedEventID);

  const result = await ctx.forget(planted.subject.id);
  const kinds = await ctx.readPayloadKinds([planted.eventID]);
  const questions = await ctx.readQuestionStates(actionID);

  expect({ result, kinds, questions }).toStrictEqual({
    result: { erasedEvents: 1, erasedResults: 0, withdrawnQuestions: 0, abandonedSends: 0 },
    kinds: ['erased'],
    questions: ['open'],
  });
});

test.each([
  { damaged: 'words', seed: seedDamagedPayload },
  { damaged: 'clear fields', seed: seedDamagedClear },
])(
  '#forget withdraws a question asked in work for the subject when its action has damaged $damaged',
  async (row) => {
    const ctx = await setupTest();
    const planted = await ctx.plantBed('north');
    const asked = await ctx.askToPlant(planted.subject.id);

    invariant(asked.kind === 'asked', `the planting ended ${asked.kind}`);

    const startedEventID = await ctx.readStartedEventID(asked.actionID);

    await row.seed(ctx.store, startedEventID);

    const result = await ctx.forget(planted.subject.id);
    const questions = await ctx.readQuestionStates(asked.actionID);

    expect({ result, questions }).toStrictEqual({
      result: { erasedEvents: 1, erasedResults: 0, withdrawnQuestions: 1, abandonedSends: 0 },
      questions: ['withdrawn'],
    });
  },
);

test.each([
  { damaged: 'words', seed: seedDamagedPayload, started: 'damaged' },
  { damaged: 'clear fields', seed: seedDamagedClear, started: 'present' },
])('#forget ends the queued send of an action it erases that has damaged $damaged', async (row) => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');
  const actionID = await ctx.order(planted.eventID);
  const startedEventID = await ctx.readStartedEventID(actionID);

  await row.seed(ctx.store, startedEventID);

  const result = await ctx.forget(planted.subject.id);
  const kinds = await ctx.readPayloadKinds([planted.eventID]);
  const payloads = await ctx.readActionPayloads(actionID);
  const send = await ctx.readSendState(actionID);

  expect({ result, kinds, started: payloads.started?.kind, send }).toStrictEqual({
    result: {
      erasedEvents: expect.any(Number),
      erasedResults: 1,
      withdrawnQuestions: 0,
      abandonedSends: 1,
    },
    kinds: ['erased'],
    started: row.started,
    send: 'abandoned',
  });
});

test.each([
  { damaged: 'words', seed: seedDamagedPayload },
  { damaged: 'clear fields', seed: seedDamagedClear },
])('#forget leaves the queued send of an unrelated action with damaged $damaged', async (row) => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');
  const other = await ctx.plantBed('south');
  const actionID = await ctx.order(other.eventID);
  const startedEventID = await ctx.readStartedEventID(actionID);

  await row.seed(ctx.store, startedEventID);

  const result = await ctx.forget(planted.subject.id);
  const kinds = await ctx.readPayloadKinds([planted.eventID]);
  const send = await ctx.readSendState(actionID);

  expect({ result, kinds, send }).toStrictEqual({
    result: { erasedEvents: 1, erasedResults: 0, withdrawnQuestions: 0, abandonedSends: 0 },
    kinds: ['erased'],
    send: 'queued',
  });
});

test.each([
  { damaged: 'words', seed: seedDamagedPayload },
  { damaged: 'clear fields', seed: seedDamagedClear },
])(
  '#forget asks again whether a send happened when its card named the subject and its action has damaged $damaged',
  async (row) => {
    const ctx = await setupTest();
    const planted = await ctx.plantBed('north');
    const actionID = await ctx.orderUnanswered(planted.eventID);
    const startedEventID = await ctx.readStartedEventID(actionID);

    await row.seed(ctx.store, startedEventID);

    const result = await ctx.forget(planted.subject.id);
    const states = await ctx.readQuestionStates(actionID);
    const open = await ctx.readOpenQuestions();
    const send = await ctx.readSendState(actionID);

    expect({ result, states, open, send }).toStrictEqual({
      result: {
        erasedEvents: expect.any(Number),
        erasedResults: 0,
        withdrawnQuestions: 1,
        abandonedSends: 0,
      },
      states: ['open', 'withdrawn'],
      open: [{ actionID, description: 'failed', probes: ['unknown'] }],
      send: 'unknown',
    });
  },
);

test('#forget asks again whether a send happened, and keeps each check, when the record of a check is damaged', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');
  const actionID = await ctx.orderUnanswered(planted.eventID);
  const probedEventID = await ctx.readEventID('kernel.send-probed');

  await seedDamagedClear(ctx.store, probedEventID);

  const result = await ctx.forget(planted.subject.id);
  const open = await ctx.readOpenQuestions();

  expect({ result, open }).toStrictEqual({
    result: {
      erasedEvents: expect.any(Number),
      erasedResults: 0,
      withdrawnQuestions: 1,
      abandonedSends: 0,
    },
    open: [{ actionID, description: 'drawn', probes: ['unknown'] }],
  });
});

test('#forget asks again with each check of the latest question about a send tried twice', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');
  const actionID = await ctx.orderUnanswered(planted.eventID);

  await ctx.retryUnanswered(actionID);
  await ctx.forget(planted.subject.id);

  const open = await ctx.readOpenQuestions();

  expect(open).toStrictEqual([{ actionID, description: 'drawn', probes: ['unknown', 'unknown'] }]);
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
      erasedResults: 0,
      withdrawnQuestions: 0,
      abandonedSends: 0,
      mayLeaveQuotes: true,
    },
    state: 'erased',
  });
});

test('#forget erases the event an erased copy was copied from', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');
  const original = await ctx.plantBed('south');
  const cutting = await ctx.takeCutting(planted.subject.id, [original.eventID]);
  const result = await ctx.forget(planted.subject.id);
  const kinds = await ctx.readPayloadKinds([planted.eventID, cutting.eventID, original.eventID]);

  expect({ result, kinds }).toStrictEqual({
    result: { erasedEvents: 3, erasedResults: 0, withdrawnQuestions: 0, abandonedSends: 0 },
    kinds: ['erased', 'erased', 'erased'],
  });
});

test('#forget leaves a copy of a copy, and what only cites the copy', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');
  const cutting = await ctx.takeCutting(planted.subject.id, []);
  const graft = await ctx.graftCutting(cutting.subject.id, 'copies');
  const cited = await ctx.graftCutting(cutting.subject.id, 'cause');
  const result = await ctx.forget(planted.subject.id);
  const kinds = await ctx.readPayloadKinds([graft.eventID, cited.eventID]);

  expect({ result, kinds }).toStrictEqual({
    result: { erasedEvents: 2, erasedResults: 0, withdrawnQuestions: 0, abandonedSends: 0 },
    kinds: ['present', 'present'],
  });
});

test('#forget leaves each copy of a subject that keeps events the forget did not erase', async () => {
  const ctx = await setupTest();
  const north = await ctx.plantBed('north');
  const shed = await ctx.plantBed('shed');
  const tool = await ctx.addToBed(shed.subject.id, 'trowel', [north.subject.id]);
  const copy = await ctx.takeCutting(shed.subject.id, []);
  const result = await ctx.forget(north.subject.id);
  const kinds = await ctx.readPayloadKinds([tool.eventID, shed.eventID, copy.eventID]);

  expect({ result, kinds }).toStrictEqual({
    result: { erasedEvents: 2, erasedResults: 0, withdrawnQuestions: 0, abandonedSends: 0 },
    kinds: ['erased', 'present', 'present'],
  });
});

test('#forget erases every event that copies the subject, and leaves a copy of their own subject', async () => {
  const ctx = await setupTest();
  const north = await ctx.plantBed('north');
  const shed = await ctx.plantBed('shed', [north.subject.id]);
  const tool = await ctx.addToBed(shed.subject.id, 'trowel', [north.subject.id]);
  const copy = await ctx.takeCutting(shed.subject.id, []);
  const result = await ctx.forget(north.subject.id);
  const kinds = await ctx.readPayloadKinds([shed.eventID, tool.eventID, copy.eventID]);

  expect({ result, kinds }).toStrictEqual({
    result: { erasedEvents: 3, erasedResults: 0, withdrawnQuestions: 0, abandonedSends: 0 },
    kinds: ['erased', 'erased', 'present'],
  });
});

test('#forget keeps the record of an action that read a subject which keeps other events', async () => {
  const ctx = await setupTest();
  const north = await ctx.plantBed('north');
  const shed = await ctx.plantBed('shed');

  await ctx.addToBed(shed.subject.id, 'trowel', [north.subject.id]);
  await ctx.look(shed.eventID, 0);

  const result = await ctx.forget(north.subject.id);
  const replay = await ctx.look(shed.eventID, 0);

  expect({ result, replay }).toStrictEqual({
    result: { erasedEvents: 2, erasedResults: 0, withdrawnQuestions: 0, abandonedSends: 0 },
    replay: {
      kind: 'done',
      actionID: expect.any(String),
      value: { name: 'shed' },
      sources: expect.any(Array),
    },
  });
});

test('#forget leaves an event no erased event was copied from', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');
  const other = await ctx.plantBed('south');

  await ctx.forget(planted.subject.id);

  const kinds = await ctx.readPayloadKinds([other.eventID]);

  expect(kinds).toStrictEqual(['present']);
});

test('#forget erases the record of an action whose result came from the subject, so a repeat under its key answers failed', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');

  await ctx.look(planted.eventID, 0);

  const result = await ctx.forget(planted.subject.id);
  const replay = await ctx.look(planted.eventID, 0);

  expect({ result, replay }).toStrictEqual({
    result: { erasedEvents: 1, erasedResults: 1, withdrawnQuestions: 0, abandonedSends: 0 },
    replay: {
      kind: 'failed',
      actionID: expect.any(String),
      reason: 'the record of this action was forgotten',
    },
  });
});

test('#act names the subject an opened event copies as a source', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');
  const cutting = await ctx.takeCutting(planted.subject.id, []);
  const result = await ctx.look(cutting.eventID, 0);

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { name: 'cutting' },
    sources: [cutting.subject, { type: 'garden.bed', id: planted.subject.id }],
  });
});

test('#forget withdraws an open question whose cause names the subject', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');
  const asked = await ctx.askToPlant(planted.subject.id);
  const result = await ctx.forget(planted.subject.id);
  const open = await ctx.readQuestionIDs('open');
  const withdrawn = await ctx.readQuestionIDs('withdrawn');

  expect({ asked: asked.kind, result, open, withdrawn }).toStrictEqual({
    asked: 'asked',
    result: { erasedEvents: 1, erasedResults: 0, withdrawnQuestions: 1, abandonedSends: 0 },
    open: [],
    withdrawn: [expect.any(String)],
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

test('#forget withdraws the card of a held action, and keeps its input, when its description read the subject', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');
  const actionID = await ctx.askToLabel(planted.eventID);
  const result = await ctx.forget(planted.subject.id);
  const payloads = await ctx.readActionPayloads(actionID);
  const withdrawn = await ctx.readQuestions('withdrawn');

  expect({ result, started: payloads.started, withdrawn }).toStrictEqual({
    result: { erasedEvents: 2, erasedResults: 1, withdrawnQuestions: 1, abandonedSends: 0 },
    started: {
      kind: 'present',
      payload: {
        actor: { id: 'owner', label: 'Owner' },
        input: { eventID: planted.eventID, label: 'shade' },
      },
    },
    withdrawn: [
      {
        actionID: expect.any(String),
        actorID: 'owner',
        cause: [],
        choices: [
          { choice: 'approve', label: 'Approve', takesEdits: true },
          { choice: 'reject', label: 'Reject' },
          { choice: 'later', label: 'Ask me later' },
        ],
        description: { kind: 'failed' },
        expiry: null,
        laterUntilMs: null,
        id: expect.any(String),
        operation: 'garden.label',
        raisedAtMs: 0,
        askedAtMs: 0,
        reason: {
          kind: 'ruling',
          reason: { credits: [], text: 'The reason was erased with the action.' },
          sendID: null,
        },
        shortID: expect.any(String),
        state: {
          atMs: 0,
          by: { kind: 'forget', subject: { type: 'garden.bed', id: planted.subject.id } },
          kind: 'withdrawn',
        },
      },
    ],
  });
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

test('#forget aborts the prepare of an action whose cause holds a subject the forget wholly erased with a copy', async () => {
  const ctx = await setupTest();
  const north = await ctx.plantBed('north');
  const shed = await ctx.plantBed('shed', [north.subject.id]);

  const tending = ctx.inBed(shed.subject.id).act('garden.tend', { eventID: null, until: 'abort' });

  await ctx.tendingStarted;

  await ctx.forget(north.subject.id);

  const result = await tending;

  expect(result).toStrictEqual({
    kind: 'failed',
    actionID: expect.any(String),
    reason: 'A forget came during this action, so nixie kept nothing from it.',
  });
});

test('#forget keeps no result of an action whose cause holds an earlier action whose result it erased', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');
  const looked = await ctx.capability().act('garden.look', { eventID: planted.eventID });

  invariant(looked.kind === 'done', `the look ended ${looked.kind}`);

  const tending = ctx
    .afterAction(looked.actionID)
    .act('garden.tend', { eventID: null, until: 'gate' });

  await ctx.tendingStarted;

  await ctx.forget(planted.subject.id);

  ctx.openGate();

  const result = await tending;

  expect(result).toStrictEqual({
    kind: 'failed',
    actionID: expect.any(String),
    reason: 'A forget came during this action, so nixie kept nothing from it.',
  });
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
    forgotten: { erasedEvents: 1, erasedResults: 0, withdrawnQuestions: 0, abandonedSends: 0 },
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

test('#forget keeps no result of an action whose prepare read the subject before the forget, and whose commit came after it', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');

  const tending = ctx.capability().act('garden.tend', { eventID: planted.eventID, until: 'gate' });

  await ctx.tendingStarted;

  await ctx.forget(planted.subject.id);

  ctx.openGate();

  const result = await tending;

  expect(result).toStrictEqual({
    kind: 'failed',
    actionID: expect.any(String),
    reason: 'A forget came during this action, so nixie kept nothing from it.',
  });
});

test('#forget keeps no refusal whose text an action read from the subject before the forget', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');

  const weeding = ctx.capability().act('garden.weed', { eventID: planted.eventID });

  await ctx.tendingStarted;

  await ctx.forget(planted.subject.id);

  ctx.openGate();

  const result = await weeding;
  const activity = await ctx.readResults('garden.weed');
  const stored = await ctx.readSettledPayload(result);

  expect({ result, activity }).toStrictEqual({
    result: {
      kind: 'failed',
      actionID: expect.any(String),
      reason: 'A forget came during this action, so nixie kept nothing from it.',
    },
    activity: ['failed'],
  });

  expect(stored).toStrictEqual({
    kind: 'present',
    payload: {
      result: {
        kind: 'failed',
        actionID: expect.any(String),
        reason: 'A forget came during this action, so nixie kept nothing from it.',
      },
    },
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

test('#forget draws the words of the action that runs it again, without what it erased', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');

  await ctx
    .capability()
    .act('garden.clear', { eventID: planted.eventID, bedID: planted.subject.id });

  const summaries = await ctx.readSummaries('garden.clear');

  expect(summaries).toStrictEqual([
    { sentence: 'Clear a bed.', fields: [{ label: 'Bed', value: 'erased' }] },
  ]);
});

test('#forget keeps the words of the action that runs it when they name another subject', async () => {
  const ctx = await setupTest();
  const north = await ctx.plantBed('north');
  const south = await ctx.plantBed('south');

  await ctx.capability().act('garden.clear', { eventID: south.eventID, bedID: north.subject.id });

  const summaries = await ctx.readSummaries('garden.clear');

  expect(summaries).toStrictEqual([
    { sentence: 'Clear a bed.', fields: [{ label: 'Bed', value: 'south' }] },
  ]);
});

test('#forget erases a refusal the action drew from the subject', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');

  ctx.openGate();

  const refused = await ctx.capability().act('garden.weed', { eventID: planted.eventID });

  invariant(refused.kind === 'refused', `the weeding ended ${refused.kind}`);

  await ctx.forget(planted.subject.id);

  const payloads = await ctx.readActionPayloads(refused.actionID);

  expect(payloads).toStrictEqual({
    started: {
      kind: 'present',
      payload: {
        actor: { id: 'owner', label: 'Owner' },
        input: { eventID: planted.eventID },
      },
    },
    settled: { kind: 'erased', erasedAtMs: 0, why: 'forget' },
  });
});

test('#forget erases a failure the action drew from the subject', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');
  const failed = await ctx.capability().act('garden.dig', { eventID: planted.eventID });

  invariant(failed.kind === 'failed', `the dig ended ${failed.kind}`);

  await ctx.forget(planted.subject.id);

  const payloads = await ctx.readActionPayloads(failed.actionID);

  expect(payloads).toStrictEqual({
    started: {
      kind: 'present',
      payload: {
        actor: { id: 'owner', label: 'Owner' },
        input: { eventID: planted.eventID },
      },
    },
    settled: { kind: 'erased', erasedAtMs: 0, why: 'forget' },
  });
});

test.each(['garden.inspect', 'garden.fence'] as const)(
  '#forget erases the failure of %s, which read the subject before it could run',
  async (operation) => {
    const ctx = await setupTest();
    const planted = await ctx.plantBed('north');
    const failed = await ctx.capability().act(operation, { eventID: planted.eventID });

    invariant(failed.kind === 'failed', `the call ended ${failed.kind}`);

    await ctx.forget(planted.subject.id);

    const payloads = await ctx.readActionPayloads(failed.actionID);

    expect(payloads).toStrictEqual({
      started: {
        kind: 'present',
        payload: {
          actor: { id: 'owner', label: 'Owner' },
          input: { eventID: planted.eventID },
        },
      },
      settled: { kind: 'erased', erasedAtMs: 0, why: 'forget' },
    });
  },
);

test('#forget erases the reason why the check of an edited card failed, when the check read the subject', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('marigolds');

  await ctx.askToStake(planted.eventID);
  await ctx.approveStake([{ path: ['stake'], value: 'glass' }], Number.POSITIVE_INFINITY);

  const traces = await forgetAndReadTraces(ctx, {
    words: 'marigolds',
    forget: () => ctx.forget(planted.subject.id),
  });

  expect(traces).toStrictEqual({
    before: ['log: garden.named', 'log: kernel.action-settled'],
    after: [],
  });
});

test('#forget erases the reason why an approval could not be judged, when the judging read the subject', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('marigolds');

  await ctx.askToStake(planted.eventID);

  // Enough for both looks at the answer and the card drawn again, and none for the approval's look.
  await ctx.approveStake([], 3);

  const traces = await forgetAndReadTraces(ctx, {
    words: 'marigolds',
    forget: () => ctx.forget(planted.subject.id),
  });

  expect(traces).toStrictEqual({
    before: ['log: garden.named', 'log: kernel.action-settled'],
    after: [],
  });
});

test('#forget erases the copy of an erased result that the answer which approved it holds', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');

  await ctx.askToLabel(planted.eventID);

  const answered = await ctx.approveLabel();

  await ctx.forget(planted.subject.id);

  const settled = await ctx.readSettledPayload(answered);

  expect(settled).toStrictEqual({ kind: 'erased', erasedAtMs: 0, why: 'forget' });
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
    first: 'erased',
    second: 'present',
  });
});

test('#forget reaches a quote whose middle link was dropped', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');
  const cutting = await ctx.takeCutting(planted.subject.id, []);
  const graft = await ctx.graftCutting(cutting.subject.id, 'quotes');

  await ctx.dropCutting(cutting.subject.id);
  await ctx.forget(planted.subject.id);

  const kinds = await ctx.readPayloadKinds([graft.eventID]);

  expect(kinds).toStrictEqual(['erased']);
});

test('#dropWords erases the words and keeps the result that read them, until a forget takes both', async () => {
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
    forgotten: { erasedEvents: 2, erasedResults: 1, withdrawnQuestions: 0, abandonedSends: 0 },
    afterForget: {
      state: 'erased',
      isErased: true,
      lastForgetSeq: expect.any(Number),
      result: 'erased',
      kinds: ['erased', 'erased'],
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

test('#forget writes nothing the second time, with a question withdrawn the first time', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');

  await ctx.look(planted.eventID, 0);
  await ctx.askToLabel(planted.eventID);
  await ctx.forget(planted.subject.id);

  const before = await ctx.readHeadSeq();
  const again = await ctx.forget(planted.subject.id);

  expect({ again, wrote: (await ctx.readHeadSeq()) - before }).toStrictEqual({
    again: { erasedEvents: 0, erasedResults: 0, withdrawnQuestions: 0, abandonedSends: 0 },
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

test('#forget takes the result of an action that opened the subject, and leaves its input', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');
  const looked = await ctx.look(planted.eventID, 0);

  invariant('actionID' in looked, 'the look is recorded');

  await ctx.forget(planted.subject.id);

  const payloads = await ctx.readActionPayloads(looked.actionID);

  expect({ started: payloads.started?.kind, settled: payloads.settled?.kind }).toStrictEqual({
    started: 'present',
    settled: 'erased',
  });
});

test('#forget takes what quotes an erased result, and leaves what someone kept a copy of', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');
  const looked = await ctx.look(planted.eventID, 0);
  const quoted = await ctx.keepResult(looked, 'quotes');
  const kept = await ctx.keepResult(looked, 'copies');

  await ctx.forget(planted.subject.id);

  const kinds = await ctx.readPayloadKinds([quoted.eventID, kept.eventID]);

  expect(kinds).toStrictEqual(['erased', 'present']);
});
