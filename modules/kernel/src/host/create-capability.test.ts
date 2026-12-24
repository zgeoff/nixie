import { expect, test } from 'bun:test';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import type { EventEnvelope, SubjectRef } from '../core-tier/types.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { buildTestService } from '../test-utils/build-test-service.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { ServiceContext, UntypedCapability } from '../types.ts';

async function setupTest() {
  const gardenKit = defineFeature<Record<string, never>>()({
    name: 'garden',
    subjects: { bed: { shortIDPrefix: 'bed' } },
    migrations: [],
  });

  const shedKit = defineFeature<Record<string, never>>()({
    name: 'shed',
    subjects: { tool: { shortIDPrefix: 'tol' } },
    migrations: [],
  });

  const changes = { changesData: true, undoable: true, destinations: [], widensAccess: false };

  const plant = gardenKit.operation({
    description: 'Plants a bed.',
    input: z.object({}),
    output: z.null(),
    impact: () => changes,
    describe: () => ({ sentence: 'Plant a bed.', fields: [] }),
    apply: async (tx) => {
      await tx.append({ kind: 'garden.planted', subject: tx.newSubject('garden.bed') });

      return done(null);
    },
  });

  const stop = gardenKit.operation({
    description: 'Stops the work for a bed.',
    input: z.object({ bedID: z.string() }),
    output: z.null(),
    impact: () => changes,
    describe: () => ({ sentence: 'Stop the work for a bed.', fields: [] }),
    apply: async (tx, input) => {
      await tx.stopCause({ type: 'garden.bed', id: input.bedID });

      return done(null);
    },
  });

  const applied: unknown[] = [];
  const labelName = z.string().transform((name) => `bed ${name.trim()}`);
  const soil = z.strictObject({ kind: z.string() });
  const notes = z.object({ text: z.string() });

  const labelInput = z.strictObject({
    name: labelName,
    rows: z.number().default(1),
    soil,
    notes,
    tags: z.record(z.string(), z.string()),
  });

  const label = gardenKit.operation({
    description: 'Labels a bed.',
    input: labelInput,
    output: z.object({ label: z.string() }),
    impact: () => changes,
    describe: () => ({ sentence: 'Label a bed.', fields: [] }),
    apply: (_tx, input) => {
      applied.push(input);

      return done({ label: input.name });
    },
  });

  const unlock = gardenKit.operation({
    description: 'Unlocks the gate, and returns its new code.',
    input: z.object({}),
    output: z.object({ code: z.string() }),
    secret: { output: ['code'] },
    impact: () => changes,
    describe: () => ({ sentence: 'Unlock the gate.', fields: [] }),
    apply: () => done({ code: 'oak-elm' }),
  });

  const relock = gardenKit.operation({
    description: 'Sets the code of a gate.',
    input: z.object({ gate: z.string(), code: z.string() }),
    output: z.null(),
    secret: { input: ['code'] },
    impact: () => changes,
    describe: () => ({ sentence: 'Set the code of a gate.', fields: [] }),
    apply: () => done(null),
  });

  const survey = gardenKit.operation({
    description: 'Surveys the garden.',
    input: z.object({}),
    output: z.null(),
    impact: () => changes,
    describe: () => ({ sentence: 'Survey the garden.', fields: [] }),
    prepare: () => Promise.resolve('all well'),
    apply: () => done(null),
  });

  const order = gardenKit.operation({
    description: 'Orders seeds.',
    input: z.object({}),
    output: z.null(),
    impact: () => changes,
    describe: () => ({ sentence: 'Order seeds.', fields: [] }),
    apply: (tx) => tx.send({}),
    send: {
      intent: z.object({}),
      retry: { kind: 'never' },
      attempt: () => Promise.resolve(null),
      record: () => Promise.resolve(),
    },
  });

  const automate = gardenKit.operation({
    description: 'Starts a watering round that goes on by itself.',
    input: z.object({}),
    output: z.null(),
    startsWork: true,
    impact: () => changes,
    describe: () => ({ sentence: 'Start a watering round.', fields: [] }),
    apply: () => done(null),
  });

  const weed = gardenKit.operation({
    description: 'Weeds a bed that was planted.',
    grantedWith: 'garden.plant',
    input: z.object({}),
    output: z.null(),
    impact: () => changes,
    describe: () => ({ sentence: 'Weed a bed.', fields: [] }),
    apply: () => done(null),
  });

  const garden = gardenKit.feature({
    operations: {
      'garden.weed': weed,
      'garden.survey': survey,
      'garden.order': order,
      'garden.automate': automate,
      'garden.relock': relock,
      'garden.plant': plant,
      'garden.stop': stop,
      'garden.label': label,
      'garden.unlock': unlock,
    },
    projections: [
      gardenKit.projection({
        name: 'beds',
        version: 1,
        kinds: ['garden.planted'],
        reset: () => Promise.resolve(),
        apply: () => Promise.resolve(),
        forget: () => Promise.resolve(),
      }),
    ],
  });

  const hang = shedKit.operation({
    description: 'Hangs a tool in the shed.',
    input: z.object({}),
    output: z.null(),
    impact: () => changes,
    describe: () => ({ sentence: 'Hang a tool.', fields: [] }),
    apply: async (tx) => {
      await tx.append({ kind: 'shed.hung', subject: tx.newSubject('shed.tool') });

      return done(null);
    },
  });

  const shed = shedKit.feature({
    operations: { 'shed.hang': hang },
    projections: [
      shedKit.projection({
        name: 'tools',
        version: 1,
        kinds: ['shed.hung'],
        reset: () => Promise.resolve(),
        apply: () => Promise.resolve(),
        forget: () => Promise.resolve(),
      }),
    ],
  });

  const held: { context: ServiceContext | null } = { context: null };

  const crew = buildTestService({
    key: 'crew',
    start: (_uses, context) => {
      held.context = context;

      return {};
    },
  });

  const testHost = await startTestHost({ features: [garden, shed], services: [crew.service] });

  const owner = testHost.capability();

  return {
    ...testHost,
    applied,
    grantForRun: (cause: readonly SubjectRef[], run: SubjectRef) =>
      held.context?.capability(owner.actor.id, ['garden.plant'], cause, { run }),
    plant: () => owner.actByName('garden.plant', {}),
    label: (input: unknown) => owner.actByName('garden.label', input),
    labelOnce: (input: unknown, once: string) => owner.actByName('garden.label', input, { once }),
    readLabelListing: () => owner.findListing('garden.label'),
    digest: (name: string, input: unknown) => owner.digest(name, input),
    digestRelock: (gate: string, code: string) => owner.digest('garden.relock', { gate, code }),
    hang: () => owner.actByName('shed.hang', {}),
    isResultKept: (name: string) => owner.isResultKept(name),
    mayReachOutside: (name: string) => owner.mayReachOutside(name),
    stopBed: (bedID: string) => owner.actByName('garden.stop', { bedID }),

    // Follows from the start of the log until the second bed is planted, or until follow ends.
    readFollowedKinds: async (capability: UntypedCapability) => {
      const controller = new AbortController();

      const kinds: EventEnvelope['kind'][] = [];

      for await (const event of capability.follow(0, controller.signal)) {
        kinds.push(event.kind);

        if (kinds.filter((kind) => kind === 'garden.planted').length === 2) {
          controller.abort();
        }
      }

      return kinds;
    },
  };
}

test('#digest changes with the input, and never with a secret field of it', async () => {
  const ctx = await setupTest();

  const digests = [
    ctx.digestRelock('north', 'oak-elm'),
    ctx.digestRelock('north', 'ash-yew'),
    ctx.digestRelock('south', 'oak-elm'),
  ].map((read) => (read.kind === 'parsed' ? read.inputDigest : null));

  expect([digests[1] === digests[0], digests[2] === digests[0]]).toStrictEqual([true, false]);
});

test('#digest gives the input as the operation reads it, without a field it does not know', async () => {
  const ctx = await setupTest();

  const read = ctx.digest('garden.relock', { gate: 'north', code: 'oak-elm', colour: 'green' });

  expect(read).toStrictEqual({
    kind: 'parsed',
    inputDigest: expect.any(String),
    input: { gate: 'north', code: 'oak-elm' },
  });
});

test('#follow yields only the events of the features in its reach to a capability that is not the user view', async () => {
  const ctx = await setupTest();

  await ctx.plant();
  await ctx.hang();
  await ctx.plant();

  const kinds = await ctx.readFollowedKinds(ctx.capability(['garden.plant']));

  expect(kinds).toStrictEqual(['garden.planted', 'garden.planted']);
});

test("#follow yields every feature's events and the kernel's records to the user's own view", async () => {
  const ctx = await setupTest();

  await ctx.plant();
  await ctx.hang();
  await ctx.plant();

  const kinds = await ctx.readFollowedKinds(ctx.capability(['garden.plant'], { inspection: true }));

  expect(kinds).toIncludeAllMembers(['garden.planted', 'shed.hung', 'kernel.action-started']);
});

test('#follow ends once a subject of its cause is stopped', async () => {
  const ctx = await setupTest();

  await ctx.plant();
  await ctx.stopBed('bed-1');

  const kinds = await ctx.readFollowedKinds(
    ctx.capability(['garden.plant'], { cause: [{ type: 'garden.bed', id: 'bed-1' }] }),
  );

  expect(kinds).toStrictEqual([]);
});

test.each([
  { operation: 'garden.label', isKept: true },
  { operation: 'garden.unlock', isKept: false },
  { operation: 'garden.nowhere', isKept: true },
])('#isResultKept answers $isKept for $operation', async (row) => {
  const ctx = await setupTest();

  expect(ctx.isResultKept(row.operation)).toBe(row.isKept);
});

test.each([
  { title: 'one that sends', operation: 'garden.order', mayReach: true },
  { title: 'one that prepares', operation: 'garden.survey', mayReach: true },
  { title: 'one that starts work', operation: 'garden.automate', mayReach: true },
  { title: 'one that only changes the store', operation: 'garden.plant', mayReach: false },
  { title: 'one outside the capability', operation: 'garden.nowhere', mayReach: false },
])('#mayReachOutside answers $mayReach for $title', async (row) => {
  const ctx = await setupTest();

  expect(ctx.mayReachOutside(row.operation)).toBe(row.mayReach);
});

test('#narrow refuses a reach wider than the capability it narrows', async () => {
  const ctx = await setupTest();

  const capability = ctx.capability(['garden.plant']);

  expect(() => capability.narrowByName(['garden.plant', 'shed.hang'], [])).toThrow(
    /cannot reach shed\.hang/u,
  );
});

test('it refuses a run that the cause does not name', async () => {
  const ctx = await setupTest();

  const bed = { type: 'garden.bed', id: 'bed-1' };

  expect(() => ctx.grantForRun([bed], { type: 'garden.bed', id: 'bed-2' })).toThrow(
    /run garden\.bed is not in the capability's cause/u,
  );
});

test('#list writes the input a caller sends, at the strictness each level keeps, and the output it gets back', async () => {
  const ctx = await setupTest();

  const listing = ctx.readLabelListing();

  expect({ input: listing?.input, output: listing?.output }).toStrictEqual({
    input: {
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      type: 'object',
      properties: {
        name: { type: 'string' },
        rows: { default: 1, type: 'number' },
        soil: {
          type: 'object',
          properties: { kind: { type: 'string' } },
          required: ['kind'],
          additionalProperties: false,
        },
        notes: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
        tags: {
          type: 'object',
          propertyNames: { type: 'string' },
          additionalProperties: { type: 'string' },
        },
      },
      required: ['name', 'soil', 'notes', 'tags'],
      additionalProperties: false,
    },
    output: {
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      type: 'object',
      properties: { label: { type: 'string' } },
      required: ['label'],
      additionalProperties: false,
    },
  });
});

test('#act gives apply the value its input schema makes from what the caller sent, once', async () => {
  const ctx = await setupTest();

  await ctx.label({
    name: '  north ',
    soil: { kind: 'loam' },
    notes: { text: 'shade', colour: 'green' },
    tags: { row: 'first' },
  });

  expect(ctx.applied).toStrictEqual([
    {
      name: 'bed north',
      rows: 1,
      soil: { kind: 'loam' },
      notes: { text: 'shade' },
      tags: { row: 'first' },
    },
  ]);
});

test.each([
  {
    level: 'the top',
    input: {
      name: 'north',
      soil: { kind: 'loam' },
      notes: { text: 'shade' },
      tags: {},
      colour: 'red',
    },
    path: [],
  },
  {
    level: 'a strict nested object',
    input: { name: 'north', soil: { kind: 'loam', depth: 3 }, notes: { text: 'shade' }, tags: {} },
    path: ['soil'],
  },
])('#act refuses an unknown field at $level of a strict input', async (row) => {
  const ctx = await setupTest();
  const result = await ctx.label(row.input);

  expect(result).toMatchObject({
    kind: 'invalid',
    issues: [{ path: row.path, code: 'unrecognized_keys' }],
  });
});

test('#act repeats a call under its key from what the caller sent, and never transforms it twice', async () => {
  const ctx = await setupTest();

  const input = { name: ' north', soil: { kind: 'loam' }, notes: { text: 'shade' }, tags: {} };

  const first = await ctx.labelOnce(input, 'thread-1/call-1');
  const replayed = await ctx.labelOnce(input, 'thread-1/call-1');

  expect({ first, replayed, applied: ctx.applied.length }).toMatchObject({
    first: { kind: 'done', value: { label: 'bed north' } },
    replayed: first,
    applied: 1,
  });
});

test('it tells the caller the ID of the action before its work runs, and nothing of a repeat', async () => {
  const ctx = await setupTest();

  const owner = ctx.capability();
  const heard: unknown[] = [];

  const act = () =>
    owner.actByName(
      'garden.label',
      { name: 'peas', soil: { kind: 'loam' }, notes: { text: '' }, tags: {} },
      {
        once: 'client-1/label',
        onStarted: (actionID) => {
          heard.push({ actionID, appliedBefore: ctx.applied.length });
        },
      },
    );

  const first = await act();

  await act();

  expect(heard).toStrictEqual([
    { actionID: 'actionID' in first ? first.actionID : null, appliedBefore: 0 },
  ]);
});

test.each([
  { granted: ['garden.plant'], plants: 'done', weeds: 'done' },
  { granted: ['garden.weed'], plants: 'unreachable', weeds: 'done' },
  { granted: ['garden.stop'], plants: 'unreachable', weeds: 'unreachable' },
])('it plants as $plants and weeds as $weeds with a grant of $granted', async (row) => {
  const ctx = await setupTest();

  const capability = ctx.capability(row.granted);

  const planted = await capability.actByName('garden.plant', {});
  const weeded = await capability.actByName('garden.weed', {});

  expect([planted.kind, weeded.kind]).toStrictEqual([row.plants, row.weeds]);
});

test('it narrows a grant with all that the narrower one covers', async () => {
  const ctx = await setupTest();

  const narrow = ctx.capability(['garden.plant', 'garden.stop']).narrowByName(['garden.plant'], []);

  const weeded = await narrow.actByName('garden.weed', {});
  const stopped = await narrow.actByName('garden.stop', { bedID: 'bed-1' });

  expect([weeded.kind, stopped.kind]).toStrictEqual(['done', 'unreachable']);
});
