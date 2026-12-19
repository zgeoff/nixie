import { expect, test } from 'bun:test';
import type { OperationName, OutputOf, ResultOf } from '@heynixie/contract';
import { ORPCError } from '@orpc/client';
import { ActionFailureError } from './action-failure-error.ts';
import { pickActDone, pickActionEnding, readDone } from './read-done.ts';
import type { ActionEnding } from './read-done.ts';
import { SendEndingError } from './send-ending-error.ts';

test.each<[string, ResultOf<'kernel.actors'>]>([
  [
    'done',
    {
      kind: 'done',
      actionID: 'a-1',
      value: [{ id: 'actor-1', role: 'assistant', label: 'nixie' }],
    },
  ],
])('#pickActionEnding reads the value of an action that ended %s', (_kind, result) => {
  expect(pickActionEnding<'kernel.actors'>(result)).toStrictEqual({
    kind: 'ran',
    value: [{ id: 'actor-1', role: 'assistant', label: 'nixie' }],
  });
});

test('#pickActionEnding reads an action stopped before it began as stopped', () => {
  expect(pickActionEnding<'kernel.actors'>({ kind: 'stopped', hasBegun: false })).toStrictEqual({
    kind: 'stopped',
  });
});

test('#pickActionEnding keeps an action stopped after it began as unfinished', () => {
  expect(pickActionEnding<'kernel.actors'>({ kind: 'stopped', hasBegun: true })).toStrictEqual({
    kind: 'unfinished',
    result: { kind: 'stopped', hasBegun: true },
  });
});

test.each<Exclude<ResultOf<OperationName>, { kind: 'done' | 'sending' | 'sent' | 'stopped' }>>([
  { kind: 'asked', actionID: 'a-1', questionID: 'q-1', shortID: 'q1' },
  { kind: 'denied', actionID: 'a-1', reason: { text: 'quiet hours', credits: [] } },
  { kind: 'refused', actionID: 'a-1', refusal: { kind: 'not-found' } },
  { kind: 'invalid', issues: [{ path: ['limit'], message: 'Give a whole number.' }] },
  { kind: 'unreachable', operation: 'kernel.actors' },
])('#pickActionEnding keeps the result of an action that ended %o', (result) => {
  expect(pickActionEnding<OperationName>(result)).toStrictEqual({ kind: 'unfinished', result });
});

test('#readDone answers the value of an action that ran', () => {
  expect(readDone('kernel.actors', { kind: 'done', actionID: 'a-1', value: [] })).toStrictEqual([]);
});

test('#readDone throws the stopping error for an action stopped before it began, so the read retries', () => {
  expect(() => readDone('kernel.actors', { kind: 'stopped', hasBegun: false })).toThrow(ORPCError);
});

test('#readDone throws the result of an action stopped after it began, so nothing retries it', () => {
  expect(() => readDone('kernel.actors', { kind: 'stopped', hasBegun: true })).toThrow(
    ActionFailureError,
  );
});

test('#readDone throws the result of an action that did not run', () => {
  expect(() =>
    readDone('kernel.actors', { kind: 'unreachable', operation: 'kernel.actors' }),
  ).toThrow(ActionFailureError);
});

test.each<[string, ResultOf<'kernel.actors'>, ActionEnding<OutputOf<'kernel.actors'>>]>([
  ['sending', { kind: 'sending', actionID: 'a-1', sendID: 's-1' }, { kind: 'sending' }],
  [
    'sent and done',
    {
      kind: 'sent',
      actionID: 'a-1',
      outcome: { kind: 'done', sent: { id: 'msg-1' }, confirmedBy: null },
    },
    { kind: 'sent' },
  ],
  [
    'sent and failed',
    { kind: 'sent', actionID: 'a-1', outcome: { kind: 'failed', reason: 'the service said no' } },
    {
      kind: 'unfinished',
      result: {
        kind: 'sent',
        actionID: 'a-1',
        outcome: { kind: 'failed', reason: 'the service said no' },
      },
    },
  ],
  [
    'sent and unknown',
    { kind: 'sent', actionID: 'a-1', outcome: { kind: 'unknown', attempts: 3 } },
    {
      kind: 'unfinished',
      result: { kind: 'sent', actionID: 'a-1', outcome: { kind: 'unknown', attempts: 3 } },
    },
  ],
  [
    'sent and abandoned',
    { kind: 'sent', actionID: 'a-1', outcome: { kind: 'abandoned', by: 'stop' } },
    {
      kind: 'unfinished',
      result: { kind: 'sent', actionID: 'a-1', outcome: { kind: 'abandoned', by: 'stop' } },
    },
  ],
])('#pickActionEnding reads a send that ended %s', (_kind, result, expected) => {
  expect(pickActionEnding<'kernel.actors'>(result)).toStrictEqual(expected);
});

test.each<['sending' | 'sent', ResultOf<'kernel.actors'>]>([
  ['sending', { kind: 'sending', actionID: 'a-1', sendID: 's-1' }],
  [
    'sent',
    { kind: 'sent', actionID: 'a-1', outcome: { kind: 'done', sent: null, confirmedBy: null } },
  ],
])('#pickActDone answers a send that ended %s as taken, with no value', (kind, result) => {
  expect(pickActDone('kernel.actors', result)).toStrictEqual({ kind });
});

test.each<[string, ResultOf<'kernel.actors'>]>([
  ['sending', { kind: 'sending', actionID: 'a-1', sendID: 's-1' }],
  [
    'sent',
    { kind: 'sent', actionID: 'a-1', outcome: { kind: 'done', sent: null, confirmedBy: null } },
  ],
])('#readDone throws the ending of a read that ended %s, which has no value', (kind, result) => {
  expect(() => readDone('kernel.actors', result)).toThrowWithMessage(
    SendEndingError,
    `kernel.actors ended ${kind}`,
  );
});
