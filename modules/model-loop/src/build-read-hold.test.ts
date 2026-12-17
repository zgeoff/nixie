import { expect, test } from 'bun:test';
import { buildReadHold } from './build-read-hold.ts';
import { buildMockEnvelope } from './test-utils/build-mock-envelope.ts';

test('it reads a hold core still lists as pending', () => {
  const readHold = buildReadHold(() => ({
    holds: () => [
      {
        holdID: 'hold-1',
        actor: { actorID: 'assistant-1', role: 'assistant' },
        operation: 'notes.write',
        input: { text: 'the gate code' },
        reason: 'no rule allows notes.write',
        atMs: 1000,
        context: {},
      },
    ],
    history: () => [],
  }));

  expect(readHold('hold-1')).toStrictEqual({ kind: 'pending' });
});

test.each([
  [
    { verdict: 'approve', outcome: 'done' },
    { kind: 'approved', outcome: 'done' },
  ],
  [
    { verdict: 'approve', outcome: 'failed' },
    { kind: 'approved', outcome: 'failed' },
  ],
  [
    { verdict: 'approve', outcome: 'invalid' },
    { kind: 'approved', outcome: 'invalid' },
  ],
  [
    { verdict: 'approve', outcome: 'denied' },
    { kind: 'approved', outcome: 'denied' },
  ],
  [{ verdict: 'reject', outcome: 'rejected' }, { kind: 'rejected' }],
  [{ verdict: 'approve', outcome: 'stopped' }, { kind: 'unavailable' }],
] as const)('it reads the settlement %o as %o', (open, state) => {
  const readHold = buildReadHold(() => ({
    holds: () => [],
    history: () => [buildMockEnvelope({ kind: 'core.held' }), buildMockEnvelope({ open })],
  }));

  expect(readHold('hold-1')).toStrictEqual(state);
});

test('it reads a hold with neither a row nor a settlement as withdrawn', () => {
  const readHold = buildReadHold(() => ({ holds: () => [], history: () => [] }));

  expect(readHold('hold-1')).toStrictEqual({ kind: 'withdrawn' });
});

test('it reads every hold as unavailable while no host is bound', () => {
  const readHold = buildReadHold(() => null);

  expect(readHold('hold-1')).toStrictEqual({ kind: 'unavailable' });
});

test('it reads a hold as unavailable when the stopped host refuses the read', () => {
  const readHold = buildReadHold(() => ({
    holds: () => {
      throw new Error('the store is closed');
    },
    history: () => [],
  }));

  expect(readHold('hold-1')).toStrictEqual({ kind: 'unavailable' });
});
