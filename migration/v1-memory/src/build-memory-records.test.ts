import { expect, test } from 'bun:test';
import { buildMemoryRecords } from './build-memory-records.ts';

function setupTest() {
  let drawn = 0;

  return {
    identity: {
      actors: { ownerID: 'owner-1', assistantID: 'assistant-1', systemID: 'system-1' },
      citeOf: (sequence: number) =>
        sequence === 1 ? { type: 'threads.message' as const, id: 'message-1' } : null,
      erasedAtOf: () => null,
      newID: () => {
        drawn += 1;

        return `00000000-0000-4000-8000-${String(drawn).padStart(12, '0')}`;
      },
    },
  };
}

test.each([
  {
    name: 'an item with no pin and no retire as one version',
    pinned: null,
    retired: null,
    kinds: ['memory.item-written'],
  },
  {
    name: 'a final pin as a flag',
    pinned: { sequence: 5, atMs: 5000, isPinned: true },
    retired: null,
    kinds: ['memory.item-written', 'memory.item-flagged'],
  },
  {
    name: 'a final retire',
    pinned: null,
    retired: { sequence: 5, atMs: 5000, isByOwner: true, isLapse: false },
    kinds: ['memory.item-written', 'memory.item-retired'],
  },
] as const)('#buildMemoryRecords imports $name', (row) => {
  const ctx = setupTest();

  const built = buildMemoryRecords(
    {
      refusals: [],
      inaccessible: [],
      items: [
        {
          itemID: 'item-1',
          shortID: 'kfern',
          isForgotten: false,
          skippedVersions: 0,
          labelSequences: [],
          labelsGone: { removed: [], discarded: [], lost: [] },
          retired: row.retired,
          pinned: row.pinned,
          versions: [
            {
              version: 1,
              sequence: 2,
              atMs: 2000,
              madeBy: 'owner',
              words: { isByOwner: true, isOwn: true, model: null },
              subject: 'self',
              untilMs: null,
              citedSequences: [],
              quotes: [],
              content: {
                kind: 'present',
                text: 'Waters the ferns',
                gist: '',
                topic: '',
                triggers: [],
              },
            },
          ],
        },
      ],
    },
    ctx.identity,
  );

  const received: unknown = [built.refusals, built.records.map((record) => record.kind)];

  expect(received).toStrictEqual([[], row.kinds]);
});

test('#buildMemoryRecords cites a message, leaves out a record with nothing to cite, and counts it', () => {
  const ctx = setupTest();

  const built = buildMemoryRecords(
    {
      refusals: [],
      inaccessible: [],
      items: [
        {
          itemID: 'item-1',
          shortID: 'kfern',
          isForgotten: false,
          skippedVersions: 0,
          labelSequences: [],
          labelsGone: { removed: [], discarded: [], lost: [] },
          retired: null,
          pinned: null,
          versions: [
            {
              version: 1,
              sequence: 3,
              atMs: 3000,
              madeBy: 'owner',
              words: { isByOwner: true, isOwn: true, model: null },
              subject: 'self',
              untilMs: null,
              citedSequences: [1, 2],
              quotes: [],
              content: {
                kind: 'present',
                text: 'Waters the ferns',
                gist: '',
                topic: '',
                triggers: [],
              },
            },
          ],
        },
      ],
    },
    ctx.identity,
  );

  expect([built.uncited, built.records.map((record) => record.references)]).toStrictEqual([
    [{ itemID: 'item-1', version: 1, sequence: 2 }],
    [[{ role: 'cites', target: { type: 'threads.message', id: 'message-1' } }]],
  ]);
});

test.each(['lost', 'discarded'] as const)(
  '#buildMemoryRecords imports a version whose key v1 %s as erased, marked so, with no erase time',
  (gone) => {
    const ctx = setupTest();

    const built = buildMemoryRecords(
      {
        refusals: [],
        inaccessible: [],
        items: [
          {
            itemID: 'item-1',
            shortID: 'kfern',
            isForgotten: false,
            skippedVersions: 1,
            labelSequences: [],
            labelsGone: { removed: [], discarded: [], lost: [] },
            retired: null,
            pinned: null,
            versions: [
              {
                version: 2,
                sequence: 3,
                atMs: 3000,
                madeBy: 'owner',
                words: { isByOwner: true, isOwn: true, model: null },
                subject: 'self',
                untilMs: null,
                citedSequences: [],
                quotes: [],
                content: { kind: 'gone', gone },
              },
            ],
          },
        ],
      },
      ctx.identity,
    );

    expect(
      built.records.map((record) => [
        record.clear?.['versions'],
        record.clear?.['v1'],
        record.content,
      ]),
    ).toStrictEqual([
      [{ change: 'write', version: 2 }, { keyGone: gone }, { kind: 'erased', erasedAtMs: null }],
    ]);
  },
);

test('#buildMemoryRecords refuses an item memory would refuse, saying how to get past it', () => {
  const ctx = setupTest();

  const built = buildMemoryRecords(
    {
      refusals: [],
      inaccessible: [],
      items: [
        {
          itemID: 'item-1',
          shortID: 'kfern',
          isForgotten: false,
          skippedVersions: 0,
          labelSequences: [],
          labelsGone: { removed: [], discarded: [], lost: [] },
          retired: null,
          pinned: null,
          versions: [
            {
              version: 0,
              sequence: 3,
              atMs: 3000,
              madeBy: 'owner',
              words: { isByOwner: true, isOwn: true, model: null },
              subject: 'self',
              untilMs: null,
              citedSequences: [],
              quotes: [],
              content: {
                kind: 'present',
                text: 'Waters the ferns',
                gist: '',
                topic: '',
                triggers: [],
              },
            },
          ],
        },
      ],
    },
    ctx.identity,
  );

  expect(built).toMatchObject({
    records: [],
    refusals: [{ code: 'memory-item-invalid', detail: expect.stringContaining('import again') }],
  });
});

test('#buildMemoryRecords credits a lapse retire to the system, not a person', () => {
  const ctx = setupTest();

  const built = buildMemoryRecords(
    {
      refusals: [],
      inaccessible: [],
      items: [
        {
          itemID: 'item-1',
          shortID: 'kfern',
          isForgotten: false,
          skippedVersions: 0,
          labelSequences: [],
          labelsGone: { removed: [], discarded: [], lost: [] },
          retired: { sequence: 5, atMs: 5000, isByOwner: false, isLapse: true },
          pinned: null,
          versions: [
            {
              version: 1,
              sequence: 2,
              atMs: 2000,
              madeBy: 'owner',
              words: { isByOwner: true, isOwn: true, model: null },
              subject: 'self',
              untilMs: null,
              citedSequences: [],
              quotes: [],
              content: {
                kind: 'present',
                text: 'Waters the ferns',
                gist: '',
                topic: '',
                triggers: [],
              },
            },
          ],
        },
      ],
    },
    ctx.identity,
  );

  expect(built.records.map((record) => [record.kind, record.actorID])).toStrictEqual([
    ['memory.item-written', 'owner-1'],
    ['memory.item-retired', 'system-1'],
  ]);
});

test('#buildMemoryRecords imports a forgotten version as erased at its erase time, with no key mark', () => {
  const ctx = setupTest();

  const built = buildMemoryRecords(
    {
      refusals: [],
      inaccessible: [],
      items: [
        {
          itemID: 'item-1',
          shortID: 'kfern',
          isForgotten: true,
          skippedVersions: 0,
          labelSequences: [],
          labelsGone: { removed: [], discarded: [], lost: [] },
          retired: null,
          pinned: null,
          versions: [
            {
              version: 1,
              sequence: 3,
              atMs: 3000,
              madeBy: 'owner',
              words: { isByOwner: true, isOwn: true, model: null },
              subject: 'self',
              untilMs: null,
              citedSequences: [],
              quotes: [],
              content: { kind: 'gone', gone: 'forgotten' },
            },
          ],
        },
      ],
    },
    { ...ctx.identity, erasedAtOf: () => 9000 },
  );

  expect(built.records.map((record) => [record.clear?.['v1'], record.content])).toStrictEqual([
    [undefined, { kind: 'erased', erasedAtMs: 9000 }],
  ]);
});

test('#buildMemoryRecords keeps both quotes of a version, the one the fact came from first', () => {
  const ctx = setupTest();

  const built = buildMemoryRecords(
    {
      refusals: [],
      inaccessible: [],
      items: [
        {
          itemID: 'item-1',
          shortID: 'kfern',
          isForgotten: false,
          skippedVersions: 0,
          labelSequences: [],
          labelsGone: { removed: [], discarded: [], lost: [] },
          retired: null,
          pinned: null,
          versions: [
            {
              version: 1,
              sequence: 3,
              atMs: 3000,
              madeBy: 'assistant',
              words: { isByOwner: false, isOwn: true, model: null },
              subject: 'owner',
              untilMs: null,
              citedSequences: [],
              quotes: [
                { sequence: 1, quote: 'the ferns are thirsty' },
                { sequence: 2, quote: 'remember that' },
              ],
              content: {
                kind: 'present',
                text: 'Waters the ferns',
                gist: '',
                topic: '',
                triggers: [],
              },
            },
          ],
        },
      ],
    },
    ctx.identity,
  );

  expect(built.records.map((record) => record.content)).toMatchObject([
    { payload: { body: { quote: 'the ferns are thirsty\nremember that' } } },
  ]);
});
