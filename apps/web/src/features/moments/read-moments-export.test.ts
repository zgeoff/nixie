import { expect, test } from 'bun:test';
import { buildMockActionRecord } from '../../system/test-utils/build-mock-action-record.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { readMomentsExport } from './read-moments-export.ts';
import { buildMockMomentRead } from './test-utils/build-mock-moment-read.ts';
import { buildMockMomentSummary } from './test-utils/build-mock-moment-summary.ts';

function setupTest() {
  const stub = buildStubNixie({
    'moments.find': { moments: [buildMockMomentSummary()], next: null, isMeaningReady: true },
    'moments.read': buildMockMomentRead(),
    'kernel.activity': {
      records: [
        buildMockActionRecord({
          rulings: [
            {
              check: 'new',
              phase: 'commit',
              atMs: 1,
              ruling: { kind: 'allow', reason: { text: 'It only reads', credits: [] } },
            },
          ],
        }),
      ],
      nextAfterSeq: 1,
      nextBeforeSeq: null,
      hasMore: false,
      isStoppedEarly: false,
    },
  });

  return { stub, controller: new AbortController() };
}

test('it gives each moment whole, with what your rules decided beside each tool use', async () => {
  const ctx = setupTest();

  const read = await readMomentsExport(ctx.stub.nixie, ctx.controller.signal);

  const { entries: _entries, next: _next, ...head } = buildMockMomentRead();

  expect(read).toStrictEqual({
    exportedAtMs: 1_800_000_000_000,
    moments: [
      {
        ...head,
        entries: [
          {
            messageID: 'message-1',
            who: 'user',
            atMs: Date.UTC(2026, 9, 1, 8),
            text: 'Which bed gets water first?',
            isCut: false,
          },
          {
            actionID: 'action-1',
            name: 'garden.read-beds',
            outcome: 'done',
            atMs: Date.UTC(2026, 9, 1, 8),
            input: '{"bed":"ferns"}',
            result: '{"moisture":"dry"}',
            isCut: false,
            rulings: [
              {
                check: 'new',
                phase: 'commit',
                atMs: 1,
                ruling: { kind: 'allow', reason: { text: 'It only reads', credits: [] } },
              },
            ],
          },
          {
            messageID: 'message-2',
            who: 'assistant',
            atMs: Date.UTC(2026, 9, 1, 8),
            text: 'The ferns, because they are dry.',
            isCut: false,
          },
        ],
      },
    ],
  });

  expect(ctx.stub.calls.map((call) => [call.operation, call.input])).toStrictEqual([
    ['moments.find', { includeRetired: true, limit: 1 }],
    ['moments.find', { includeRetired: true, limit: 50 }],
    ['moments.read', { momentID: 'moment-1', include: 'all' }],
    ['kernel.activity', { actionID: 'action-1' }],
    ['moments.find', { includeRetired: true, limit: 1 }],
  ]);
});

test('it reads a moment again from the start when it changed between two pages', async () => {
  const ctx = setupTest();
  const said = { messageID: 'message-1', who: 'user', atMs: 0, isCut: false } as const;
  const old = { ...said, text: 'The ferns.' };
  const next = { ...said, text: 'The beans.' };

  const pages = [
    buildMockMomentRead({ version: 1, entries: [old], next: '1' }),
    buildMockMomentRead({ version: 2, entries: [], next: null }),
    buildMockMomentRead({ version: 2, entries: [next], next: null }),
  ];

  ctx.stub.updateValueByInput('moments.read', () => pages.shift() ?? buildMockMomentRead());

  const read = await readMomentsExport(ctx.stub.nixie, ctx.controller.signal);

  expect(read.moments).toMatchObject([{ version: 2, entries: [{ text: 'The beans.' }] }]);
});

test('it reads every moment again when something was forgotten while it ran', async () => {
  const ctx = setupTest();
  const said = { messageID: 'message-1', who: 'user', atMs: 0, isCut: false } as const;
  const nixie: { forgetSeq: number; text: string | null } = { forgetSeq: 4, text: 'The ferns.' };

  ctx.stub.updateValueByInput('moments.find', () => ({
    moments: [buildMockMomentSummary()],
    next: null,
    isMeaningReady: true,
    lastForgetSeq: nixie.forgetSeq,
  }));

  ctx.stub.updateValueByInput('moments.read', () => {
    const read = buildMockMomentRead({ entries: [{ ...said, text: nixie.text }] });

    // another device forgets the message as soon as this one has read it
    nixie.forgetSeq = 9;
    nixie.text = null;

    return read;
  });

  const read = await readMomentsExport(ctx.stub.nixie, ctx.controller.signal);

  expect(read.moments).toMatchObject([{ entries: [{ messageID: 'message-1', text: null }] }]);
});

test('it says which moment nixie cannot read, and goes on', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('moments.read', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'damaged' },
  });

  const read = await readMomentsExport(ctx.stub.nixie, ctx.controller.signal);

  expect(read.moments).toStrictEqual([{ ...buildMockMomentSummary(), isDamaged: true }]);
});

test('it leaves out a moment forgotten since the list was read', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('moments.read', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'not-found' },
  });

  const read = await readMomentsExport(ctx.stub.nixie, ctx.controller.signal);

  expect(read.moments).toStrictEqual([]);
});

test('it gives nothing once it is stopped halfway', async () => {
  const ctx = setupTest();
  const gate = ctx.stub.hold('kernel.activity');
  const reading = readMomentsExport(ctx.stub.nixie, ctx.controller.signal);

  ctx.controller.abort();
  gate.resolve();

  await expect(reading).rejects.toThrow();
});
