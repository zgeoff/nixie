import { expect, test } from 'bun:test';
import { pickLiveTurns } from './pick-live-turns.ts';
import type { LiveTurn } from './types.ts';

test('it holds the turn that the stream tells of, beside the turns of other inboxes', () => {
  const fern = { turnID: 'turn-1', retryWait: null };

  const turns = pickLiveTurns(new Map([['fern-inbox', fern]]), {
    kind: 'preview',
    preview: { kind: 'turn-started', threadID: 'moss-inbox', turnID: 'turn-2' },
  });

  expect(turns).toStrictEqual(
    new Map([
      ['fern-inbox', fern],
      ['moss-inbox', { turnID: 'turn-2', retryWait: null }],
    ]),
  );
});

test.each([
  [
    'the time of its next try',
    { kind: 'retry-wait', threadID: 'fern-inbox', reason: 'overloaded', nextAtMs: 30_000 },
    { reason: 'overloaded', nextAtMs: 30_000 },
  ],
  [
    'what it waits for',
    { kind: 'model-wait', threadID: 'fern-inbox', waitsFor: { kind: 'sandbox-host' } },
    { waitsFor: { kind: 'sandbox-host' } },
  ],
] as const)('it holds %s in place of the wait before', (_name, preview, retryWait) => {
  const turns = pickLiveTurns(
    new Map([['fern-inbox', { turnID: 'turn-1', retryWait: { reason: 'quota', nextAtMs: 9000 } }]]),
    { kind: 'preview', preview },
  );

  expect(turns).toStrictEqual(new Map([['fern-inbox', { turnID: 'turn-1', retryWait }]]));
});

test.each([
  ['the turn tries again', { kind: 'retry-wait-ended', threadID: 'fern-inbox' }, 'turn-1'],
  ['a turn starts', { kind: 'turn-started', threadID: 'fern-inbox', turnID: 'turn-2' }, 'turn-2'],
] as const)('it drops the wait when %s', (_name, preview, turnID) => {
  const turns = pickLiveTurns(
    new Map([['fern-inbox', { turnID: 'turn-1', retryWait: { reason: 'quota', nextAtMs: 9000 } }]]),
    { kind: 'preview', preview },
  );

  expect(turns).toStrictEqual(new Map([['fern-inbox', { turnID, retryWait: null }]]));
});

test('it drops the turn that ends, and keeps that of another inbox', () => {
  const moss = { turnID: 'turn-2', retryWait: null };

  const turns = pickLiveTurns(
    new Map<string, LiveTurn>([
      ['fern-inbox', { turnID: 'turn-1', retryWait: { reason: 'quota', nextAtMs: 9000 } }],
      ['moss-inbox', moss],
    ]),
    {
      kind: 'preview',
      preview: {
        kind: 'turn-ended',
        threadID: 'fern-inbox',
        turnID: 'turn-1',
        outcome: 'finished',
      },
    },
  );

  expect(turns).toStrictEqual(new Map([['moss-inbox', moss]]));
});

test('it drops every turn when the stream opens again, which tells of those still open', () => {
  const turns = pickLiveTurns(new Map([['fern-inbox', { turnID: 'turn-1', retryWait: null }]]), {
    kind: 'opened',
    headSeq: 4,
    feedID: 'feed-1',
  });

  expect(turns).toStrictEqual(new Map());
});
