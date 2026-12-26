import { expect, test } from 'bun:test';
import { toTagged } from '@zgeoff/std';
import type { SendID } from '../../types.ts';
import { buildMockActionRecordFacts } from '../test-utils/build-mock-action-record-facts.ts';
import { buildActionRecord } from './build-action-record.ts';

test('it lists each ruling with its reason', () => {
  const facts = buildMockActionRecordFacts({
    rulings: [
      {
        check: 'new',
        phase: 'before-prepare',
        ruling: 'allow',
        atMs: 100,
        reason: { kind: 'present', reason: { text: 'Notes are allowed', credits: [] } },
      },
    ],
  });

  expect(buildActionRecord(facts).rulings).toStrictEqual([
    {
      check: 'new',
      phase: 'before-prepare',
      ruling: { kind: 'allow', reason: { text: 'Notes are allowed', credits: [] } },
      atMs: 100,
    },
  ]);
});

test("it says a ruling's reason was forgotten once its payload is erased", () => {
  const facts = buildMockActionRecordFacts({
    rulings: [
      { check: 'answer', phase: 'commit', ruling: 'deny', atMs: 200, reason: { kind: 'erased' } },
    ],
  });

  expect(buildActionRecord(facts).rulings).toStrictEqual([
    {
      check: 'answer',
      phase: 'commit',
      ruling: {
        kind: 'deny',
        reason: { text: 'The reason for this ruling was forgotten.', credits: [] },
      },
      atMs: 200,
    },
  ]);
});

test("it says a ruling's reason is unreadable when its payload is missing or damaged", () => {
  const facts = buildMockActionRecordFacts({
    rulings: [
      { check: 'new', phase: 'commit', ruling: 'allow', atMs: 300, reason: { kind: 'unreadable' } },
    ],
  });

  expect(buildActionRecord(facts).rulings).toStrictEqual([
    {
      check: 'new',
      phase: 'commit',
      ruling: {
        kind: 'allow',
        reason: {
          text: 'The reason for this ruling is missing from the store or damaged.',
          credits: [],
        },
      },
      atMs: 300,
    },
  ]);
});

test('it builds the whole record of a settled action', () => {
  const facts = buildMockActionRecordFacts({
    summary: { sentence: 'Add a note.', fields: [{ label: 'Title', value: 'Shop' }] },
    reads: [{ type: 'notes.note', id: 'n-1' }],
    sources: [{ type: 'notes.note', id: 'n-1' }],
  });

  const record: unknown = buildActionRecord(facts);

  expect(record).toStrictEqual({
    id: 'a-1',
    shortID: 'a1234',
    operation: 'notes.add',
    summary: { sentence: 'Add a note.', fields: [{ label: 'Title', value: 'Shop' }] },
    actorID: 'assistant',
    cause: [{ type: 'agent.thread', id: 't-1' }],
    atMs: 100,
    rulings: [],
    reads: [{ type: 'notes.note', id: 'n-1' }],
    sources: [{ type: 'notes.note', id: 'n-1' }],
    result: 'done',
    sends: [],
  });
});

test('it gives no sources for a result that named none', () => {
  expect(
    buildActionRecord(buildMockActionRecordFacts({ state: 'denied', sources: null })).sources,
  ).toStrictEqual([]);
});

test.each([
  ['unknown', 'unknown'],
  ['done', 'done'],
  ['failed', 'failed'],
  ['abandoned', 'abandoned'],
] as const)('it shows a %s send as %s', (state, outcome) => {
  const facts = buildMockActionRecordFacts({
    state: 'sending',
    sends: [{ sendID: toTagged<SendID>('s-1'), state, mayHaveGone: false, tooLate: false }],
  });

  const sends: unknown = buildActionRecord(facts).sends;

  expect(sends).toStrictEqual([{ sendID: 's-1', outcome, sources: [] }]);
});

test.each(['queued', 'waiting-answer', 'attempting', 'working'] as const)(
  'it shows a %s send as pending, and says where it stands',
  (state) => {
    const facts = buildMockActionRecordFacts({
      state: 'sending',
      sends: [{ sendID: toTagged<SendID>('s-1'), state, mayHaveGone: false, tooLate: false }],
    });

    const sends: unknown = buildActionRecord(facts).sends;

    expect(sends).toStrictEqual([{ sendID: 's-1', outcome: 'pending', state, sources: [] }]);
  },
);

test('it says that an abandoned send may have gone when its outcome says so', () => {
  const facts = buildMockActionRecordFacts({
    state: 'sent',
    sends: [
      { sendID: toTagged<SendID>('s-1'), state: 'abandoned', mayHaveGone: true, tooLate: false },
    ],
  });

  const sends: unknown = buildActionRecord(facts).sends;

  expect(sends).toStrictEqual([
    { sendID: 's-1', outcome: 'abandoned', mayHaveGone: true, sources: [] },
  ]);
});

test('it shows an action that has not settled as preparing', () => {
  const facts = buildMockActionRecordFacts({ state: 'preparing' });

  expect(buildActionRecord(facts).result).toBe('preparing');
});
