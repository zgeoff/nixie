import { expect, test } from 'bun:test';
import { buildMockThreadRecord } from '../test-utils/build-mock-thread-record.ts';
import type { V1Moment, V1MomentSource, V1ThreadRecord } from '../types.ts';
import { collectMomentPlan } from './collect-moment-plan.ts';

function setupTest() {
  const moment: V1Moment = {
    momentID: 'moment-1',
    shortID: 'waterplan1',
    thread: 'conversation',
    firstSequence: 1,
    lastSequence: 2,
    state: 'active',
  };

  const kept = buildMockThreadRecord({
    sequence: 10,
    kind: 'moment_kept',
    payload: { momentID: 'moment-1', firstSequence: 1, lastSequence: 2, keptBy: 'model' },
    content: { kind: 'open', fields: { title: 'Watering' } },
  });

  return {
    kept,

    // A change that the user made, which v1 kept on no thread.
    buildUserEdit: (sequence: number, change: unknown, fields: Record<string, unknown> = {}) =>
      buildMockThreadRecord({
        sequence,
        kind: 'moment_edited',
        thread: null,
        payload: { momentID: 'moment-1', editedBy: 'owner', change },
        content: { kind: 'open', fields },
      }),
    buildModelEdit: (sequence: number, change: unknown, fields: Record<string, unknown> = {}) =>
      buildMockThreadRecord({
        sequence,
        kind: 'moment_edited',
        payload: { momentID: 'moment-1', editedBy: 'model', change },
        content: { kind: 'open', fields },
      }),
    buildRetirement: (sequence: number, isRetired: boolean) =>
      buildMockThreadRecord({
        sequence,
        kind: 'moment_retired',
        payload: { momentID: 'moment-1', isRetired },
      }),
    buildSource: (
      changes: readonly V1ThreadRecord[],
      row: Partial<V1Moment> = {},
      links: V1MomentSource['links'] = [],
    ): V1MomentSource => ({
      moments: [{ ...moment, ...row }],
      reflectionMomentIDs: [],
      links,
      changes,
      stretches: [
        buildMockThreadRecord({ sequence: 1, kind: 'owner_message', messageSeq: 101 }),
        buildMockThreadRecord({ sequence: 2, kind: 'model.reply', messageSeq: 102 }),
        buildMockThreadRecord({ sequence: 3, kind: 'owner_message', messageSeq: 103 }),
      ],
    }),
  };
}

test('it replays every change of the words into a version of its own', () => {
  const ctx = setupTest();
  const by = { reflectionID: 'reflection-1', model: 'brook-large' };

  const plan = collectMomentPlan(
    ctx.buildSource(
      [
        ctx.kept,
        ctx.buildUserEdit(11, { kind: 'title' }, { title: 'How the garden gets watered' }),
        ctx.buildUserEdit(12, { kind: 'note' }, { note: 'Ask again in spring.' }),
        ctx.buildModelEdit(13, { kind: 'reflection', ...by }, { reflection: 'Too often.' }),
        ctx.buildModelEdit(14, { kind: 'reflection', ...by }, { reflection: 'Twice a week.' }),
        ctx.buildModelEdit(15, { kind: 'edges', firstSequence: 2, lastSequence: 3 }),
      ],
      { firstSequence: 2, lastSequence: 3 },
    ),
  );

  expect(plan.refusals).toStrictEqual([]);

  expect(
    plan.moments[0]?.versions.map((version) => [version.isByUser, version.body]),
  ).toStrictEqual([
    [
      false,
      {
        title: 'Watering',
        isTitleYours: false,
        note: null,
        reflections: [],
        threadID: 'conversation',
        firstSeq: 101,
        lastSeq: 102,
        recordCount: 2,
      },
    ],
    [true, expect.objectContaining({ title: 'How the garden gets watered', isTitleYours: true })],
    [true, expect.objectContaining({ note: { text: 'Ask again in spring.', atMs: 12_000 } })],
    [
      false,
      expect.objectContaining({ reflections: [expect.objectContaining({ text: 'Too often.' })] }),
    ],
    [
      false,
      expect.objectContaining({
        reflections: [{ ...by, provider: 'v1', text: 'Twice a week.', atMs: 14_000 }],
      }),
    ],
    [
      false,
      {
        title: 'How the garden gets watered',
        isTitleYours: true,
        note: { text: 'Ask again in spring.', atMs: 12_000 },
        reflections: [{ ...by, provider: 'v1', text: 'Twice a week.', atMs: 14_000 }],
        threadID: 'conversation',
        firstSeq: 102,
        lastSeq: 103,
        recordCount: 2,
      },
    ],
  ]);
});

test('it takes a removed reflection and an emptied note out of the last version', () => {
  const ctx = setupTest();
  const by = { reflectionID: 'reflection-1', model: 'brook-large' };

  const plan = collectMomentPlan(
    ctx.buildSource([
      ctx.kept,
      ctx.buildUserEdit(11, { kind: 'note' }, { note: 'Ask again in spring.' }),
      ctx.buildModelEdit(12, { kind: 'reflection', ...by }, { reflection: 'Too often.' }),
      ctx.buildUserEdit(13, { kind: 'note' }, { note: '' }),
      ctx.buildUserEdit(14, { kind: 'reflection_removed', reflectionID: 'reflection-1' }),
    ]),
  );

  expect(plan.moments[0]?.versions.at(-1)?.body).toMatchObject({ note: null, reflections: [] });
});

test('it counts neither a link nor a retirement as a version, and keeps both', () => {
  const ctx = setupTest();

  const linked = buildMockThreadRecord({
    sequence: 11,
    kind: 'moment_linked',
    payload: { momentID: 'moment-1', itemID: 'memory-1', isLinked: true },
  });

  const plan = collectMomentPlan(
    ctx.buildSource([ctx.kept, linked, ctx.buildRetirement(12, true)], { state: 'retired' }, [
      { momentID: 'moment-1', itemID: 'memory-1', sequence: 11, isItemThere: true },
    ]),
  );

  expect(plan.moments).toMatchObject([
    {
      versions: [{ sequence: 10 }],
      links: [{ sequence: 11, atMs: 11_000, isByUser: false, itemID: 'memory-1' }],
      retired: { sequence: 12, atMs: 12_000, isByUser: false },
    },
  ]);
});

test('it brings back a moment that v1 restored', () => {
  const ctx = setupTest();

  const plan = collectMomentPlan(
    ctx.buildSource([ctx.kept, ctx.buildRetirement(11, true), ctx.buildRetirement(12, false)]),
  );

  expect(plan.moments[0]?.retired).toBeNull();
});

test("it names a task's thread as v2 does", () => {
  const ctx = setupTest();
  const plan = collectMomentPlan(ctx.buildSource([ctx.kept], { thread: 'gardenrun1' }));

  expect(plan.moments[0]?.versions[0].body.threadID).toBe('tasks/gardenrun1');
});

test('it leaves out a moment that v1 forgot, and one with words that v1 lost', () => {
  const ctx = setupTest();
  const gone = { ...ctx.kept, content: { kind: 'gone' } } as const;
  const forgotten = collectMomentPlan(ctx.buildSource([gone], { state: 'destroyed' }));
  const lost = collectMomentPlan(ctx.buildSource([gone]));

  expect([forgotten, lost]).toStrictEqual([
    {
      moments: [],
      skipped: [{ momentID: 'moment-1', reason: 'moments that v1 forgot' }],
      refusals: [],
    },
    {
      moments: [],
      skipped: [{ momentID: 'moment-1', reason: 'moments with words that v1 lost with their key' }],
      refusals: [],
    },
  ]);
});

test('it refuses a moment that v1 was still forgetting', () => {
  const ctx = setupTest();
  const plan = collectMomentPlan(ctx.buildSource([ctx.kept], { state: 'destroying' }));

  expect(plan.refusals.map((refusal) => refusal.code)).toStrictEqual(['moment-forget-open']);
});

test.each([
  ['edges that its records never gave it', { lastSequence: 3 }],
  ['a state that its records never gave it', { state: 'retired' }],
])('it refuses a moment whose row has %s', (_case, row) => {
  const ctx = setupTest();
  const plan = collectMomentPlan(ctx.buildSource([ctx.kept], row));

  expect(plan.refusals.map((refusal) => refusal.code)).toStrictEqual(['moment-records-broken']);
});

test('it refuses a moment with a record of a shape that v1 never wrote', () => {
  const ctx = setupTest();
  const plan = collectMomentPlan(ctx.buildSource([ctx.kept, ctx.buildUserEdit(11, 'tidy')]));

  expect(plan.refusals.map((refusal) => refusal.code)).toStrictEqual(['moment-records-broken']);
});

test('it finds nothing to refuse in words that the check has not opened', () => {
  const ctx = setupTest();
  const plan = collectMomentPlan(ctx.buildSource([{ ...ctx.kept, content: { kind: 'unread' } }]));

  expect(plan.refusals).toStrictEqual([]);
});

test('it leaves out a link to a memory that did not arrive, and counts it', () => {
  const ctx = setupTest();

  const linked = buildMockThreadRecord({
    sequence: 11,
    kind: 'moment_linked',
    payload: { momentID: 'moment-1', itemID: 'memory-1', isLinked: true },
  });

  const plan = collectMomentPlan(
    ctx.buildSource([ctx.kept, linked], {}, [
      { momentID: 'moment-1', itemID: 'memory-1', sequence: 11, isItemThere: false },
    ]),
  );

  expect(plan.moments).toMatchObject([{ links: [], lostLinks: 1 }]);
});
