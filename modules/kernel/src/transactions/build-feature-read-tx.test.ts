import { expect, expectTypeOf, test } from 'bun:test';
import {
  seedDamagedAttachment,
  seedDamagedClear,
  seedDamagedPayload,
} from '@heynixie/events/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import type { SubjectRef } from '../core-tier/types.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startTestBoard } from '../questions/test-utils/start-test-board.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { AnyScope, AttemptContext, ReadTx } from '../types.ts';

async function setupTest() {
  const gardenKit = defineFeature<Record<string, never>>()({
    name: 'garden',
    subjects: { bed: { shortIDPrefix: 'bed', forget: 'plain' } },
    migrations: [],
  });

  const shedKit = defineFeature<Record<string, never>>()({
    name: 'shed',
    subjects: { tool: { shortIDPrefix: 'tol', forget: 'plain' } },
    migrations: [],
  });

  const surveyed = z.array(z.string());

  const survey = gardenKit.operation({
    description: 'Opens the payloads of the events it is given, in one batch.',
    input: z.strictObject({ eventIDs: surveyed }),
    output: z.number(),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Survey the beds', fields: [] }),
    apply: async (tx, input) => {
      const opened = await tx.readPayloads(input.eventIDs);

      return done(opened.size);
    },
  });

  const plant = gardenKit.operation({
    description: 'Plants a crop in a new bed behind the gate, whose code the log never keeps.',
    input: z.strictObject({ crop: z.string(), code: z.string() }),
    output: z.string(),
    secret: { input: ['code'] },
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => ({ sentence: `Plant ${input.crop}`, fields: [] }),
    apply: async (tx, input) => {
      const bed = tx.newSubject('garden.bed');

      await tx.append({
        kind: 'garden.sown',
        subject: bed,

        payload: { crop: input.crop },
      });

      return done(bed.id);
    },
  });

  const census = gardenKit.operation({
    description: 'Lists the crops of the latest plantings.',
    input: z.strictObject({}),
    output: z.array(z.unknown()),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Count the plantings', fields: [] }),
    apply: async (tx) => {
      const planted = await tx.readOwnActions('garden.plant', { limit: 10 });

      return done(planted.map((action) => action.input));
    },
  });

  const graft = gardenKit.operation({
    description: 'Grafts a crop onto a tree, which the test policy always asks about.',
    input: z.strictObject({ crop: z.string() }),
    output: z.string(),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => ({ sentence: `Graft ${input.crop}`, fields: [] }),
    expiresAtMs: () => 7000,
    apply: (_tx, input) => done(input.crop),
  });

  const garden = gardenKit.feature({
    operations: {
      'garden.survey': survey,
      'garden.plant': plant,
      'garden.census': census,
      'garden.graft': graft,
    },
    projections: [
      gardenKit.projection({
        name: 'beds',
        version: 1,
        kinds: ['garden.sown', 'garden.bed-dug'],
        reset: () => Promise.resolve(),
        apply: () => Promise.resolve(),
        forget: () => Promise.resolve(),
      }),
    ],
  });

  const shed = shedKit.feature({
    operations: {},
    projections: [
      shedKit.projection({
        name: 'tools',
        version: 1,
        kinds: ['shed.stored'],
        reset: () => Promise.resolve(),
        apply: () => Promise.resolve(),
        forget: () => Promise.resolve(),
      }),
    ],
  });

  const testHost = await startTestHost({
    features: [garden, shed],
    policy: (_wired, input) =>
      Promise.resolve({
        kind: input.operation === 'garden.graft' ? 'ask' : 'allow',
        reason: { text: 'ask before grafting', credits: [] },
      }),
  });

  return {
    ...testHost,
    digBed: () =>
      testHost.write(garden, async (tx) => {
        const bed = tx.newSubject('garden.bed');

        await tx.append({ kind: 'garden.bed-dug', subject: bed });

        return bed;
      }),
    readState: (subject: SubjectRef) => testHost.read(garden, (tx) => tx.readSubjectState(subject)),
    sow: (crop: string) =>
      testHost.write(garden, async (tx) => {
        const subject = tx.newSubject('garden.bed');

        const envelope = await tx.append({
          kind: 'garden.sown',
          subject,

          payload: { crop },
          attachments: [
            {
              attachmentID: crypto.randomUUID(),
              bytes: new TextEncoder().encode(`photo of ${crop}`),
            },
          ],
        });

        return {
          bedID: subject.id,
          eventID: envelope.eventID,
          attachmentID: envelope.attachments[0]?.attachmentID ?? 'none',
        };
      }),
    writeTool: (tool: string) =>
      testHost.write(shed, async (tx) => {
        const envelope = await tx.append({
          kind: 'shed.stored',
          subject: tx.newSubject('shed.tool'),

          payload: { tool },
        });

        return envelope.eventID;
      }),
    forgetBed: (bedID: string) =>
      testHost.write(garden, (tx) => tx.forget({ type: 'garden.bed', id: bedID })),
    sowFrom: (crop: string, source: SubjectRef) =>
      testHost.write(garden, async (tx) => {
        const subject = tx.newSubject('garden.bed');

        const envelope = await tx.append({
          kind: 'garden.sown',
          subject,
          payload: { crop },
          references: [source].map((target) => ({ role: 'copies', target })),
        });

        return { bedID: subject.id, eventID: envelope.eventID };
      }),
    survey: (eventIDs: string[]) => testHost.capability().act('garden.survey', { eventIDs }),
    plant: (crop: string, code: string) =>
      testHost.capability().act('garden.plant', { crop, code }),
    takeCensus: () => testHost.capability().act('garden.census', {}),
    graft: (crop: string) => testHost.capability().act('garden.graft', { crop }),
    readOwnActions: (operation: string, limit: number) =>
      testHost.read(garden, (tx) => tx.readOwnActions(operation, { limit })),
    readPayload: (eventID: string) => testHost.read(garden, (tx) => tx.readPayload(eventID)),
    readPayloads: (eventIDs: string[]) => testHost.read(garden, (tx) => tx.readPayloads(eventIDs)),
    readKernelEventID: async () => {
      await testHost.capability().act('kernel.actors', {});

      const controller = new AbortController();

      for await (const event of testHost.capability().follow(0, controller.signal)) {
        if (event.kind.startsWith('kernel.')) {
          controller.abort();

          return event.eventID;
        }
      }

      throw new Error('the action recorded no kernel event');
    },
    pause: () => testHost.capability().act('kernel.pause', {}),
    resume: () => testHost.capability().act('kernel.resume', {}),
    resumeOnly: (subject: SubjectRef) =>
      testHost.capability().act('kernel.resume', { only: subject }),
    holdBed: (bedID: string, reason: string) =>
      testHost.write(garden, (tx) => tx.hold({ type: 'garden.bed', id: bedID }, reason)),
    hangTool: (tool: string) =>
      testHost.write(shed, async (tx) => {
        const subject = tx.newSubject('shed.tool');

        await tx.append({ kind: 'shed.stored', subject, payload: { tool } });

        return subject;
      }),
    holdTool: (toolID: string, reason: string) =>
      testHost.write(shed, (tx) => tx.hold({ type: 'shed.tool', id: toolID }, reason)),
    readHolds: () => testHost.read(garden, (tx) => tx.readHolds()),
    stopTool: (toolID: string) =>
      testHost.write(shed, (tx) => tx.stopCause({ type: 'shed.tool', id: toolID })),
    readCauseState: (cause: readonly SubjectRef[]) =>
      testHost.read(garden, (tx) => tx.readCauseState(cause)),
    readAttachment: (eventID: string, attachmentID: string) =>
      testHost.read(garden, (tx) => tx.readAttachment(eventID, attachmentID)),
    readAttachmentText: (eventID: string, attachmentID: string) =>
      testHost.read(garden, async (tx) => {
        const read = await tx.readAttachment(eventID, attachmentID);

        return read.kind === 'present'
          ? { kind: 'present', text: new TextDecoder().decode(read.bytes) }
          : read;
      }),
  };
}

test('#readHolds gives no hold on a store nothing holds', async () => {
  const ctx = await setupTest();
  const holds = await ctx.readHolds();

  expect(holds).toStrictEqual([]);
});

test("#readHolds gives a pause and a hold on the feature's own subject, each with its reason", async () => {
  const ctx = await setupTest();
  const bed = await ctx.digBed();

  const pausedAtMs = ctx.clock.now();

  await ctx.pause();

  ctx.clock.advance(1000);

  await ctx.holdBed(bed.id, 'frost');

  const holds = await ctx.readHolds();

  expect(holds).toStrictEqual([
    {
      subject: { type: 'kernel.everything', id: 'everything' },
      reason: { kind: 'paused' },
      sinceMs: pausedAtMs,
    },
    {
      subject: bed,
      reason: { kind: 'feature', reason: 'garden.frost' },
      sinceMs: pausedAtMs + 1000,
    },
  ]);
});

test("#readHolds gives a feature no hold on another feature's subject, with its own and the store's", async () => {
  const ctx = await setupTest();
  const bed = await ctx.digBed();
  const tool = await ctx.hangTool('rake');

  const pausedAtMs = ctx.clock.now();

  await ctx.pause();

  ctx.clock.advance(1000);

  await ctx.holdTool(tool.id, 'rust');

  ctx.clock.advance(1000);

  await ctx.holdBed(bed.id, 'frost');

  const holds = await ctx.readHolds();

  expect(holds).toStrictEqual([
    {
      subject: { type: 'kernel.everything', id: 'everything' },
      reason: { kind: 'paused' },
      sinceMs: pausedAtMs,
    },
    {
      subject: bed,
      reason: { kind: 'feature', reason: 'garden.frost' },
      sinceMs: pausedAtMs + 2000,
    },
  ]);
});

test('#readCauseState reads a cause that nothing stopped or holds as free', async () => {
  const ctx = await setupTest();
  const bed = await ctx.digBed();
  const tool = await ctx.hangTool('rake');
  const state = await ctx.readCauseState([bed, tool]);

  expect(state).toStrictEqual({ stopped: null, held: null });
});

test("#readCauseState reads the stopped subject of a cause, another feature's too", async () => {
  const ctx = await setupTest();
  const bed = await ctx.digBed();
  const tool = await ctx.hangTool('rake');

  await ctx.stopTool(tool.id);

  const state = await ctx.readCauseState([bed, tool]);

  expect(state).toStrictEqual({ stopped: tool, held: null });
});

test("#readCauseState reads a hold on another feature's subject in the cause as held, with no reason", async () => {
  const ctx = await setupTest();
  const bed = await ctx.digBed();
  const tool = await ctx.hangTool('rake');

  await ctx.holdTool(tool.id, 'rust');

  const state = await ctx.readCauseState([bed, tool]);

  expect(state).toStrictEqual({ stopped: null, held: { subject: tool, scope: 'cause' } });
});

test("#readCauseState reads a cause free of a hold on another feature's subject outside it", async () => {
  const ctx = await setupTest();
  const bed = await ctx.digBed();
  const tool = await ctx.hangTool('rake');

  await ctx.holdTool(tool.id, 'rust');

  const state = await ctx.readCauseState([bed]);

  expect(state).toStrictEqual({ stopped: null, held: null });
});

test('#readCauseState reads a pause of all of nixie as held on everything', async () => {
  const ctx = await setupTest();
  const bed = await ctx.digBed();

  await ctx.pause();

  const state = await ctx.readCauseState([bed]);

  expect(state).toStrictEqual({
    stopped: null,
    held: { subject: { type: 'kernel.everything', id: 'everything' }, scope: 'all' },
  });
});

test("#readCauseState reads a restored store's hold as held on all of nixie", async () => {
  const ctx = await setupTest();
  const bed = await ctx.digBed();

  await ctx.writeRestored({ copyID: 'copy-1', takenAtMs: 0 });

  const state = await ctx.readCauseState([bed]);

  expect(state).toStrictEqual({
    stopped: null,
    held: { subject: { type: 'kernel.everything', id: 'everything' }, scope: 'all' },
  });
});

test('#readCauseState reads a cause as free while a subject of it is let through a pause of all of nixie', async () => {
  const ctx = await setupTest();
  const bed = await ctx.digBed();
  const tool = await ctx.hangTool('rake');

  await ctx.pause();
  await ctx.resumeOnly(bed);

  const state = await ctx.readCauseState([bed, tool]);

  expect(state).toStrictEqual({ stopped: null, held: null });
});

test('#readCauseState reads a let-through subject as held by the next pause of all of nixie', async () => {
  const ctx = await setupTest();
  const bed = await ctx.digBed();

  await ctx.pause();
  await ctx.resumeOnly(bed);
  await ctx.resume();
  await ctx.pause();

  const state = await ctx.readCauseState([bed]);

  expect(state).toStrictEqual({
    stopped: null,
    held: { subject: { type: 'kernel.everything', id: 'everything' }, scope: 'all' },
  });
});

test('#readCauseState reads a hold on a subject of the cause ahead of an older pause of all of nixie', async () => {
  const ctx = await setupTest();
  const bed = await ctx.digBed();
  const tool = await ctx.hangTool('rake');

  await ctx.pause();

  ctx.clock.advance(1000);

  await ctx.holdTool(tool.id, 'rust');

  const state = await ctx.readCauseState([bed, tool]);

  expect(state).toStrictEqual({ stopped: null, held: { subject: tool, scope: 'cause' } });
});

test('#readCauseState reads a hold on a subject of the cause that was let through a pause of all of nixie', async () => {
  const ctx = await setupTest();
  const bed = await ctx.digBed();
  const tool = await ctx.hangTool('rake');

  await ctx.pause();
  await ctx.holdTool(tool.id, 'rust');
  await ctx.resumeOnly(bed);

  const state = await ctx.readCauseState([bed, tool]);

  expect(state).toStrictEqual({ stopped: null, held: { subject: tool, scope: 'cause' } });
});

test('#readPayload opens a present payload, and reports an erased one', async () => {
  const ctx = await setupTest();
  const sown = await ctx.sow('bean');
  const present = await ctx.readPayload(sown.eventID);

  await ctx.forgetBed(sown.bedID);

  const erased = await ctx.readPayload(sown.eventID);

  expect({ present, erased }).toStrictEqual({
    present: { kind: 'present', payload: { crop: 'bean' } },
    erased: { kind: 'erased', why: 'forget' },
  });
});

test('#readPayload reports a damaged payload as a value naming the event', async () => {
  const ctx = await setupTest();
  const sown = await ctx.sow('bean');

  await seedDamagedPayload(ctx.store, sown.eventID);

  const opened = await ctx.readPayload(sown.eventID);

  expect(opened).toStrictEqual({ kind: 'damaged', detail: expect.stringContaining(sown.eventID) });
});

test("#readPayload refuses another feature's event", async () => {
  const ctx = await setupTest();
  const eventID = await ctx.writeTool('trowel');

  const opening = ctx.readPayload(eventID);

  await expect(opening).rejects.toThrow(
    `garden may not read the event ${eventID}, which another owner holds`,
  );
});

test('#readPayload refuses an event the log does not hold', async () => {
  const ctx = await setupTest();

  const opening = ctx.readPayload('no-such-event');

  await expect(opening).rejects.toThrow(
    'garden read the event no-such-event, which the log does not hold',
  );
});

test('#readPayloads gives each event of a mixed batch what reading it alone gives', async () => {
  const ctx = await setupTest();
  const bean = await ctx.sow('bean');
  const dill = await ctx.sow('dill');
  const kale = await ctx.sow('kale');

  await ctx.forgetBed(dill.bedID);

  await seedDamagedPayload(ctx.store, kale.eventID);

  const damaged = await ctx.readPayload(kale.eventID);
  const opened = await ctx.readPayloads([kale.eventID, bean.eventID, dill.eventID, bean.eventID]);

  expect([...opened]).toStrictEqual([
    [kale.eventID, damaged],
    [bean.eventID, { kind: 'present', payload: { crop: 'bean' } }],
    [dill.eventID, { kind: 'erased', why: 'forget' }],
  ]);
});

test('#readPayloads refuses a batch with an event the log does not hold beside a damaged one', async () => {
  const ctx = await setupTest();
  const kale = await ctx.sow('kale');

  await seedDamagedClear(ctx.store, kale.eventID);

  const opening = ctx.readPayloads([kale.eventID, 'no-such-event']);

  await expect(opening).rejects.toThrow(
    'garden read the event no-such-event, which the log does not hold',
  );
});

test('#readPayloads opens nothing for an empty list', async () => {
  const ctx = await setupTest();
  const opened = await ctx.readPayloads([]);

  expect([...opened]).toStrictEqual([]);
});

test('#readPayloads freezes each payload', async () => {
  const ctx = await setupTest();
  const bean = await ctx.sow('bean');
  const dill = await ctx.sow('dill');
  const opened = await ctx.readPayloads([bean.eventID, dill.eventID]);

  const payloads = [...opened.values()].map((read) =>
    read.kind === 'present' ? read.payload : null,
  );

  expect(payloads).toSatisfyAll((payload) => payload !== null && Object.isFrozen(payload));
});

test("#readPayloads refuses a batch that holds another feature's event", async () => {
  const ctx = await setupTest();
  const bean = await ctx.sow('bean');
  const eventID = await ctx.writeTool('trowel');

  await expect(ctx.readPayloads([bean.eventID, eventID])).rejects.toThrow(
    `garden may not read the event ${eventID}, which another owner holds`,
  );
});

test('#readPayloads refuses a batch that holds an event the log does not hold', async () => {
  const ctx = await setupTest();
  const bean = await ctx.sow('bean');

  await expect(ctx.readPayloads([bean.eventID, 'no-such-event'])).rejects.toThrow(
    'garden read the event no-such-event, which the log does not hold',
  );
});

test('#readPayloads counts the subjects read directly, in the order of the events given', async () => {
  const ctx = await setupTest();
  const bean = await ctx.sow('bean');
  const dill = await ctx.sowFrom('dill', { type: 'garden.bed', id: 'seed-tray' });
  const surveyed = await ctx.survey([dill.eventID, bean.eventID]);

  expect(surveyed).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: 2,
    sources: [
      { type: 'garden.bed', id: dill.bedID },
      { type: 'garden.bed', id: bean.bedID },
    ],
  });
});

test('#readAttachment opens an attachment of its own event', async () => {
  const ctx = await setupTest();
  const sown = await ctx.sow('fennel');
  const read = await ctx.readAttachmentText(sown.eventID, sown.attachmentID);

  expect(read).toStrictEqual({ kind: 'present', text: 'photo of fennel' });
});

test('#readAttachment reads an attachment of an erased event as erased', async () => {
  const ctx = await setupTest();
  const sown = await ctx.sow('fennel');

  await ctx.forgetBed(sown.bedID);

  const read = await ctx.readAttachmentText(sown.eventID, sown.attachmentID);

  expect(read).toStrictEqual({ kind: 'erased' });
});

test('#readAttachment reports a damaged attachment as a value', async () => {
  const ctx = await setupTest();
  const sown = await ctx.sow('fennel');

  await seedDamagedAttachment(ctx.store, sown.attachmentID);

  const read = await ctx.readAttachmentText(sown.eventID, sown.attachmentID);

  expect(read).toStrictEqual({ kind: 'damaged', detail: expect.any(String) });
});

test('#readAttachment refuses an attachment that belongs to another event', async () => {
  const ctx = await setupTest();
  const fennel = await ctx.sow('fennel');
  const dill = await ctx.sow('dill');

  const reading = ctx.readAttachmentText(fennel.eventID, dill.attachmentID);

  await expect(reading).rejects.toThrow(
    `the attachment ${dill.attachmentID} does not belong to the event ${fennel.eventID}`,
  );
});

test("#readAttachment refuses an attachment of another feature's event", async () => {
  const ctx = await setupTest();
  const eventID = await ctx.writeTool('trowel');

  const reading = ctx.readAttachmentText(eventID, 'none');

  await expect(reading).rejects.toThrow(
    `garden may not read the event ${eventID}, which another owner holds`,
  );
});

test('#readSubjectState reads a subject the log holds as present, and an ID it never held as unknown', async () => {
  const ctx = await setupTest();
  const bed = await ctx.digBed();
  const present = await ctx.readState(bed);
  const unknownID = await ctx.readState({ type: 'garden.bed', id: crypto.randomUUID() });
  const unknownType = await ctx.readState({ type: 'mail.message', id: bed.id });

  expect({ present, unknownID, unknownType }).toStrictEqual({
    present: 'present',
    unknownID: 'unknown',
    unknownType: 'unknown',
  });
});

test('#readSubjectState reads a forgotten subject as erased', async () => {
  const ctx = await setupTest();
  const bed = await ctx.digBed();

  await ctx.forgetBed(bed.id);

  const state = await ctx.readState(bed);

  expect(state).toBe('erased');
});

test("#readPayload refuses the kernel's own event to a feature", async () => {
  const ctx = await setupTest();
  const eventID = await ctx.readKernelEventID();

  await expect(ctx.readPayload(eventID)).rejects.toThrow(
    `garden may not read the event ${eventID}, which another owner holds`,
  );
});

test("#readAttachment refuses an attachment of the kernel's own event to a feature", async () => {
  const ctx = await setupTest();
  const eventID = await ctx.readKernelEventID();

  await expect(ctx.readAttachment(eventID, 'any-attachment')).rejects.toThrow(
    `garden may not read the event ${eventID}, which another owner holds`,
  );
});

test('#readOwnActions lists the newest actions of the operation first, up to the limit, with what each record holds', async () => {
  const ctx = await setupTest();

  await ctx.plant('bean', '1111');
  await ctx.plant('pea', '2222');
  await ctx.plant('kale', '3333');
  await ctx.survey([]);

  const listed = await ctx.readOwnActions('garden.plant', 2);

  expect(listed).toStrictEqual([
    {
      id: expect.any(String),
      questionShortID: null,
      deadlineMs: null,
      actorID: expect.any(String),
      askedAtMs: expect.any(Number),
      state: 'done',
      input: { kind: 'present', value: { crop: 'kale', code: expect.any(String) } },
    },
    {
      id: expect.any(String),
      questionShortID: null,
      deadlineMs: null,
      actorID: expect.any(String),
      askedAtMs: expect.any(Number),
      state: 'done',
      input: { kind: 'present', value: { crop: 'pea', code: expect.any(String) } },
    },
  ]);
});

test('#readOwnActions gives an action that asked the short ID of the question its caller was given, and its end', async () => {
  const ctx = await setupTest();
  const asked = await ctx.graft('apple');

  invariant(asked.kind === 'asked', `the graft ended ${asked.kind}`);

  const listed = await ctx.readOwnActions('garden.graft', 1);

  expect(listed).toStrictEqual([
    {
      id: asked.actionID,
      questionShortID: asked.shortID,
      deadlineMs: 7000,
      actorID: expect.any(String),
      askedAtMs: expect.any(Number),
      state: 'asked',
      input: { kind: 'present', value: { crop: 'apple' } },
    },
  ]);
});

test('#readOwnActions gives a mark in place of a secret field, never its value', async () => {
  const ctx = await setupTest();

  await ctx.plant('bean', '1111');

  const [listed] = await ctx.readOwnActions('garden.plant', 1);

  expect(listed?.input).toStrictEqual({
    kind: 'present',
    value: { crop: 'bean', code: expect.stringMatching(/^nixie-keeps-no-copy/u) },
  });
});

test('#readOwnActions preserves the redacted input after forgetting the bed', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plant('bean', '1111');

  invariant(planted.kind === 'done', 'the bean was planted');

  await ctx.forgetBed(planted.value);

  const [listed] = await ctx.readOwnActions('garden.plant', 1);

  expect(listed).toStrictEqual({
    id: expect.any(String),
    questionShortID: null,
    deadlineMs: null,
    actorID: expect.any(String),
    askedAtMs: expect.any(Number),
    state: 'done',
    input: {
      kind: 'present',
      value: { crop: 'bean', code: expect.stringMatching(/^nixie-keeps-no-copy/u) },
    },
  });
});

test('#readOwnActions leaves the census intact when a bed is forgotten', async () => {
  const ctx = await setupTest();
  const planted = await ctx.plant('bean', '1111');

  invariant(planted.kind === 'done', 'the bean was planted');

  const taken = await ctx.takeCensus();

  invariant(taken.kind === 'done', taken.kind);

  const before = await ctx.readActionPayloads(taken.actionID);
  const activity = await ctx.capability().act('kernel.activity', { actionID: taken.actionID });

  await ctx.forgetBed(planted.value);

  const after = await ctx.readActionPayloads(taken.actionID);

  expect(activity).toMatchObject({
    value: { records: [{ reads: [{ type: 'kernel.action', id: planted.actionID }] }] },
  });

  expect(before.settled).toMatchObject({
    kind: 'present',
    payload: { result: { value: taken.value } },
  });

  expect(after.settled).toStrictEqual(before.settled);
});

test("#readOwnActions refuses an operation that another feature owns, by name, as derived bytes refuse another owner's event", async () => {
  const ctx = await setupTest();

  await expect(ctx.readOwnActions('shed.lend', 5)).rejects.toThrow(
    'garden may not read the actions of shed.lend, which another owner holds',
  );
});

test("#readOpenQuestions keeps a feature's read transaction usable where any feature's is", () => {
  interface Shed {
    readonly name: 'shed';
    readonly tables: Record<string, never>;
    readonly subjects: 'shed.tool';
  }

  expectTypeOf<ReadTx<Shed>>().toExtend<ReadTx<AnyScope>>();
  expectTypeOf<AttemptContext<Shed>['read']>().toExtend<AttemptContext['read']>();
});

test('#readOpenQuestions lists a card by what its action uses, and leaves it out for anything else', async () => {
  const ctx = await startTestBoard();
  const actionID = await ctx.pin('larkspur');
  const waiting = await ctx.readWaitingOn('left');
  const elsewhere = await ctx.readWaitingOn('right');

  expect({
    waiting: waiting.map((question) => question.actionID),
    elsewhere,
  }).toStrictEqual({ waiting: [actionID], elsewhere: [] });
});
