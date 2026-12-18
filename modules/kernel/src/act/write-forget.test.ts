import { expect, test } from 'bun:test';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';

async function setupTest() {
  const kit = defineFeature<Record<string, never>>()({
    name: 'garden',
    subjects: { bed: { shortIDPrefix: 'b' }, cutting: { shortIDPrefix: 'c' } },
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

      return { sentence: `Label ${name} as ${input.label}.`, fields: [] };
    },
    apply: (_tx, input) => Promise.resolve(done({ label: input.label })),
  });

  const garden = kit.feature({
    operations: { 'garden.look': look, 'garden.plant': plant, 'garden.label': label },
    projections: [
      kit.projection({
        name: 'names',
        version: '1',
        kinds: ['garden.named', 'garden.cutting-taken'],
        reset: () => Promise.resolve(),
        apply: () => Promise.resolve(),
        forget: () => Promise.resolve(),
      }),
    ],
  });

  const testHost = await startTestHost({
    features: [garden],
    policy: (_wired, input) => {
      const held = ['garden.plant', 'garden.label'].includes(input.operation);

      if (held && input.check.kind === 'new') {
        return Promise.resolve({
          kind: 'ask',
          reason: { text: 'ask before planting', credits: [] },
        });
      }

      return Promise.resolve({ kind: 'allow', reason: { text: 'allowed', credits: [] } });
    },
  });

  return {
    ...testHost,
    plantBed: (name: string, copiedBedIDs: readonly string[] = []) =>
      testHost.write(garden, (tx) =>
        tx.append({
          kind: 'garden.named',
          subject: tx.newSubject('garden.bed'),
          references: copiedBedIDs.map((id) => ({
            role: 'copies',
            target: { type: 'garden.bed', id },
          })),
          payload: { name },
        }),
      ),
    addToBed: (bedID: string, name: string, copiedBedIDs: readonly string[]) =>
      testHost.write(garden, (tx) =>
        tx.append({
          kind: 'garden.named',
          subject: { type: 'garden.bed', id: bedID },
          references: copiedBedIDs.map((id) => ({
            role: 'copies',
            target: { type: 'garden.bed', id },
          })),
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
    graftCutting: (cuttingID: string, role: 'copies' | 'cause') =>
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
    readQuestions: async (state: 'open' | 'withdrawn') => {
      const listed = await testHost.capability().act('kernel.questions', { state });

      return listed.kind === 'done' ? listed.value : listed.kind;
    },
    readQuestionIDs: async (state: 'open' | 'withdrawn') => {
      const listed = await testHost.capability().act('kernel.questions', { state });

      return listed.kind === 'done' ? listed.value.map((question) => question.id) : listed.kind;
    },
    look: (eventID: string, count: number) =>
      testHost
        .capability()
        .act(
          'garden.look',
          { eventID },
          { journal: { toolUseID: 'tool-1', operation: 'garden.look', count } },
        ),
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

test('#forget erases each event that records a copy of an erased copy, and leaves one that only cites it', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');
  const cutting = await ctx.takeCutting(planted.subject.id, []);
  const graft = await ctx.graftCutting(cutting.subject.id, 'copies');
  const cited = await ctx.graftCutting(cutting.subject.id, 'cause');
  const result = await ctx.forget(planted.subject.id);
  const kinds = await ctx.readPayloadKinds([graft.eventID, cited.eventID]);

  expect({ result, kinds }).toStrictEqual({
    result: { erasedEvents: 3, erasedResults: 0, withdrawnQuestions: 0, abandonedSends: 0 },
    kinds: ['erased', 'present'],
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

test('#forget erases each copy of a subject once the forget erased every event of it', async () => {
  const ctx = await setupTest();
  const north = await ctx.plantBed('north');
  const shed = await ctx.plantBed('shed', [north.subject.id]);
  const tool = await ctx.addToBed(shed.subject.id, 'trowel', [north.subject.id]);
  const copy = await ctx.takeCutting(shed.subject.id, []);
  const result = await ctx.forget(north.subject.id);
  const kinds = await ctx.readPayloadKinds([shed.eventID, tool.eventID, copy.eventID]);

  expect({ result, kinds }).toStrictEqual({
    result: { erasedEvents: 4, erasedResults: 0, withdrawnQuestions: 0, abandonedSends: 0 },
    kinds: ['erased', 'erased', 'erased'],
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

test('#forget erases the record of an action whose result came from the subject', async () => {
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
      reason: 'a record this step read has since been forgotten, so the script stops here',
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

test('#forget erases a held action, and withdraws its card, when its description read the subject', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plantBed('north');
  const actionID = await ctx.askToLabel(planted.eventID);
  const result = await ctx.forget(planted.subject.id);
  const payloads = await ctx.readActionPayloads(actionID);
  const withdrawn = await ctx.readQuestions('withdrawn');

  expect({ result, started: payloads.started, withdrawn }).toStrictEqual({
    result: { erasedEvents: 1, erasedResults: 1, withdrawnQuestions: 1, abandonedSends: 0 },
    started: { kind: 'erased', erasedAtMs: 0 },
    withdrawn: [
      {
        actionID: expect.any(String),
        actorID: 'owner',
        cause: [],
        choices: [
          { choice: 'approve', label: 'Approve' },
          { choice: 'reject', label: 'Reject' },
          { choice: 'later', label: 'Ask me later' },
        ],
        description: { kind: 'failed' },
        expiry: null,
        laterUntilMs: null,
        id: expect.any(String),
        operation: 'garden.label',
        raisedAtMs: 0,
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
