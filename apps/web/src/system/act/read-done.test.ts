import { expect, test } from 'bun:test';
import type { OperationName, ResultOf } from '@heynixie/contract';
import { ORPCError } from '@orpc/client';
import { ActionFailureError } from './action-failure-error.ts';
import { pickActionEnding, readDone } from './read-done.ts';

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

test.each([
  ['sending', { kind: 'sending', actionID: 'a-1', sendID: 's-1' }],
  [
    'sent',
    { kind: 'sent', actionID: 'a-1', outcome: { kind: 'failed', reason: 'the service said no' } },
  ],
] as const)('#pickActionEnding reads an action that ended %s as unfinished', (_kind, result) => {
  expect(pickActionEnding<'kernel.actors'>(result)).toStrictEqual({ kind: 'unfinished', result });
});
