import { expect, test } from 'bun:test';
import { collectKeyStates } from './collect-key-states.ts';

test('it reads a record whose key is in the key store as present', () => {
  const states = collectKeyStates(
    [{ sequence: 3, kind: 'owner_message', thread: 'conversation', keyID: 'k-3' }],
    {
      presentKeyIDs: new Set(['k-3']),
      erasures: [],
      expiredKeys: [],
      legacyForgets: [],
      sessionMarks: [],
      threads: new Map(),
    },
  );

  expect(states.get(3)).toStrictEqual({ kind: 'present' });
});

test.each([
  ['listed by ID', { keyIDs: ['k-4'], keyThread: null, keyFamily: null }, 'k-4'],
  ['on a cleared thread', { keyIDs: [], keyThread: 'conversation', keyFamily: null }, 'k-4'],
  [
    'in an erased key family',
    { keyIDs: [], keyThread: null, keyFamily: 'item-1' },
    'item-1/child-2',
  ],
])(
  'it reads a missing key %s, written before the erasure finished, as forgotten at the finish',
  (_case, selection, keyID) => {
    const states = collectKeyStates(
      [{ sequence: 4, kind: 'owner_message', thread: 'conversation', keyID }],
      {
        presentKeyIDs: new Set(),
        erasures: [
          {
            erasureID: 'e-1',
            kind: 'record',
            startedSequence: 5,
            finishedSequence: 6,
            finishedAtMs: 6000,
            cleanupSequences: [],
            targetID: null,
            ...selection,
          },
        ],
        expiredKeys: [],
        legacyForgets: [],
        sessionMarks: [],
        threads: new Map(),
      },
    );

    expect(states.get(4)).toStrictEqual({ kind: 'forgotten', erasedAtMs: 6000 });
  },
);

test.each([
  ['listed by ID', { keyIDs: ['k-10'], keyThread: null, keyFamily: null }, 'k-10'],
  ['on a cleared thread', { keyIDs: [], keyThread: 'conversation', keyFamily: null }, 'k-10'],
  [
    'in an erased key family',
    { keyIDs: [], keyThread: null, keyFamily: 'item-1' },
    'item-1/child-10',
  ],
])(
  'it reads a missing key %s, written after the erasure finished, as lost',
  (_case, selection, keyID) => {
    const states = collectKeyStates(
      [{ sequence: 10, kind: 'owner_message', thread: 'conversation', keyID }],
      {
        presentKeyIDs: new Set(),
        erasures: [
          {
            erasureID: 'e-1',
            kind: 'record',
            startedSequence: 5,
            finishedSequence: 6,
            finishedAtMs: 6000,
            cleanupSequences: [],
            targetID: null,
            ...selection,
          },
        ],
        expiredKeys: [],
        legacyForgets: [],
        sessionMarks: [],
        threads: new Map(),
      },
    );

    expect(states.get(10)).toStrictEqual({ kind: 'lost' });
  },
);

test('it reads a missing key that a finished expiry listed as forgotten', () => {
  const states = collectKeyStates(
    [{ sequence: 2, kind: 'tool_result', thread: 'conversation', keyID: 'k-2' }],
    {
      presentKeyIDs: new Set(),
      erasures: [
        {
          erasureID: 'e-1',
          kind: 'expiry',
          startedSequence: 5,
          finishedSequence: 6,
          finishedAtMs: 6000,
          keyIDs: [],
          keyThread: null,
          keyFamily: null,
          cleanupSequences: [],
          targetID: null,
        },
      ],
      expiredKeys: [{ keyID: 'k-2', startedSequence: 5 }],
      legacyForgets: [],
      sessionMarks: [],
      threads: new Map(),
    },
  );

  expect(states.get(2)).toStrictEqual({ kind: 'forgotten', erasedAtMs: 6000 });
});

test('it reads a missing key that only an unfinished expiry listed as lost', () => {
  const states = collectKeyStates(
    [{ sequence: 2, kind: 'tool_result', thread: 'conversation', keyID: 'k-2' }],
    {
      presentKeyIDs: new Set(),
      erasures: [],
      expiredKeys: [{ keyID: 'k-2', startedSequence: 5 }],
      legacyForgets: [],
      sessionMarks: [],
      threads: new Map(),
    },
  );

  expect(states.get(2)).toStrictEqual({ kind: 'lost' });
});

test('it reads a missing key that a finished legacy forget names as forgotten at that forget', () => {
  const states = collectKeyStates(
    [{ sequence: 2, kind: 'owner_message', thread: 'conversation', keyID: 'k-2' }],
    {
      presentKeyIDs: new Set(),
      erasures: [],
      expiredKeys: [],
      legacyForgets: [{ recordSequence: 2, sequence: 7, atMs: 7000 }],
      sessionMarks: [],
      threads: new Map(),
    },
  );

  expect(states.get(2)).toStrictEqual({ kind: 'forgotten', erasedAtMs: 7000 });
});

test.each([
  ['a later transcript opening', 'model.message', 'model.transcript_opened'],
  ['a later session invalidation', 'model.message', 'model.session_invalidated'],
  ['a later session invalidation', 'model.session_summarized', 'model.session_invalidated'],
])(
  'it reads a routine record with no key after %s on its thread as discarded',
  (_case, kind, markKind) => {
    const states = collectKeyStates([{ sequence: 5, kind, thread: 'task-1', keyID: 'k-5' }], {
      presentKeyIDs: new Set(),
      erasures: [],
      expiredKeys: [],
      legacyForgets: [],
      sessionMarks: [{ kind: markKind, thread: 'task-1', sequence: 8 }],
      threads: new Map(),
    });

    expect(states.get(5)).toStrictEqual({ kind: 'discarded' });
  },
);

test.each([
  ['with no later session mark', 'model.message', []],
  [
    'with a session mark only on another thread',
    'model.message',
    [{ kind: 'model.session_invalidated', thread: 'task-2', sequence: 8 }],
  ],
  [
    'with a session mark only before it',
    'model.message',
    [{ kind: 'model.transcript_opened', thread: 'task-1', sequence: 3 }],
  ],
  [
    'after only a transcript opening',
    'model.session_summarized',
    [{ kind: 'model.transcript_opened', thread: 'task-1', sequence: 8 }],
  ],
])('it reads a routine record with no key %s as lost', (_case, kind, sessionMarks) => {
  const states = collectKeyStates([{ sequence: 5, kind, thread: 'task-1', keyID: 'k-5' }], {
    presentKeyIDs: new Set(),
    erasures: [],
    expiredKeys: [],
    legacyForgets: [],
    sessionMarks,
    threads: new Map(),
  });

  expect(states.get(5)).toStrictEqual({ kind: 'lost' });
});

test('it reads any other missing key with no erasure as lost', () => {
  const states = collectKeyStates(
    [{ sequence: 5, kind: 'owner_message', thread: 'conversation', keyID: 'k-5' }],
    {
      presentKeyIDs: new Set(),
      erasures: [],
      expiredKeys: [],
      legacyForgets: [],
      sessionMarks: [{ kind: 'model.session_invalidated', thread: 'conversation', sequence: 8 }],
      threads: new Map(),
    },
  );

  expect(states.get(5)).toStrictEqual({ kind: 'lost' });
});

test.each([
  ['on the same thread', 'task-1', { kind: 'discarded' }],
  ['on another thread', 'task-2', { kind: 'lost' }],
] as const)(
  'it reads a summary with no key, after an erasure cleans the sessions of a record %s, as expected',
  (_case, cleanedThread, expected) => {
    const states = collectKeyStates(
      [{ sequence: 5, kind: 'model.session_summarized', thread: 'task-1', keyID: 'k-5' }],
      {
        presentKeyIDs: new Set(),
        erasures: [
          {
            erasureID: 'e-1',
            kind: 'record',
            startedSequence: 8,
            finishedSequence: 9,
            finishedAtMs: 9000,
            keyIDs: ['k-2'],
            keyThread: null,
            keyFamily: null,
            cleanupSequences: [2],
            targetID: null,
          },
        ],
        expiredKeys: [],
        legacyForgets: [],
        sessionMarks: [],
        threads: new Map([[2, cleanedThread]]),
      },
    );

    expect(states.get(5)).toStrictEqual(expected);
  },
);

test.each([
  [
    'a finished erasure',
    [
      {
        erasureID: 'e-1',
        kind: 'record',
        startedSequence: 5,
        finishedSequence: 6,
        finishedAtMs: 6000,
        keyIDs: ['k-2'],
        keyThread: null,
        keyFamily: null,
        cleanupSequences: [],
        targetID: null,
      },
    ],
    [],
  ],
  ['a finished legacy forget', [], [{ recordSequence: 2, sequence: 7, atMs: 7000 }]],
])(
  'it reads a key still present after %s forgot its record as contradicted',
  (_case, erasures, legacyForgets) => {
    const states = collectKeyStates(
      [{ sequence: 2, kind: 'owner_message', thread: 'conversation', keyID: 'k-2' }],
      {
        presentKeyIDs: new Set(['k-2']),
        erasures,
        expiredKeys: [],
        legacyForgets,
        sessionMarks: [],
        threads: new Map(),
      },
    );

    expect(states.get(2)).toStrictEqual({ kind: 'contradicted' });
  },
);
