import { expect, test } from 'bun:test';
import { DEFAULT_LOOP_SETTINGS } from '../constants.ts';
import type { LoopRecord } from '../state/types.ts';
import type { ModelRetry } from '../types.ts';
import { pickRetry } from './pick-retry.ts';

// A turn whose two requests were both refused their key, the second at 40.
function setupTest() {
  const kept = { turnID: 't-1', erased: false };

  const sent = {
    ...kept,
    kind: 'request-started',
    purpose: 'turn',
    contextWindow: 1000,
    choice: { provider: 'greenhouse', model: 'greenhouse-1', effort: 'high' },
  } as const;

  const refused = {
    ...kept,
    kind: 'request-ended',
    purpose: 'turn',
    outcome: 'failed',
    error: 'auth',
  } as const;

  const records: readonly LoopRecord[] = [
    {
      ...kept,
      kind: 'input',
      zone: 'UTC',
      wake: false,
      messageID: 'm-1',
      source: { type: 'conversation.message', id: 'm-1' },
      sentAtMs: 1,
      seq: 1,
      eventID: 'e-1',
      atMs: 1,
    },
    { ...sent, requestID: 'r-1', seq: 2, eventID: 'e-2', atMs: 10 },
    { ...refused, requestID: 'r-1', seq: 3, eventID: 'e-3', atMs: 20 },
    { ...sent, requestID: 'r-2', seq: 4, eventID: 'e-4', atMs: 30 },
    { ...refused, requestID: 'r-2', seq: 5, eventID: 'e-5', atMs: 40 },
  ];

  return { records };
}

test.each<{
  readonly title: string;
  readonly known: { readonly turnID: string; readonly retry: ModelRetry | null } | null;
  readonly expected: ModelRetry | null;
}>([
  {
    title: 'reads the wait from the records when the process knows nothing of the turn',
    known: null,
    expected: { reason: 'auth', nextAtMs: 540 },
  },
  {
    title: 'reads the wait from the records when the process knows another turn',
    known: { turnID: 't-0', retry: null },
    expected: { reason: 'auth', nextAtMs: 540 },
  },
  {
    title: 'reads the wait from the records when it began before a restart',
    known: { turnID: 't-1', retry: { reason: 'auth', nextAtMs: 0 } },
    expected: { reason: 'auth', nextAtMs: 540 },
  },
  {
    title: 'gives the wait that the process announced',
    known: { turnID: 't-1', retry: { reason: 'rate_limit', nextAtMs: 900 } },
    expected: { reason: 'rate_limit', nextAtMs: 900 },
  },
  {
    title: 'gives no wait once the process announced its end, before the next request is recorded',
    known: { turnID: 't-1', retry: null },
    expected: null,
  },
])('it $title', (row) => {
  const ctx = setupTest();

  expect(pickRetry(ctx.records, DEFAULT_LOOP_SETTINGS, 50, row.known)).toStrictEqual(row.expected);
});
