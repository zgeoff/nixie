import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/events';
import { parseActionClear } from './parse-action-clear.ts';

test.each([
  [
    'kernel.action-started',
    {
      operation: 'garden.plant',
      actorID: 'owner',
      work: null,
      cause: [{ type: 'garden.visit', id: 'visit-1' }],
      onlyUses: [{ type: 'garden.bed', in: ['bed-1'] }],
      inputDigest: 'digest-1',
      askedAtMs: 5,
      once: 'step-1',
      routine: true,
    },
  ],
  [
    'kernel.action-started',
    {
      operation: 'garden.plant',
      actorID: 'owner',
      work: null,
      cause: [],
      inputDigest: 'digest-1',
      askedAtMs: 5,
    },
  ],
  ['kernel.action-ruled', { position: 0, check: 'new', phase: 'commit', ruling: 'allow' }],
  ['kernel.action-settled', { state: 'done', reads: [] }],
  [
    'kernel.action-settled',
    {
      state: 'rejected',
      reads: [{ type: 'garden.bed', id: 'bed-1' }],
      sources: [{ type: 'garden.bed', id: 'bed-1' }],
      earlierShortID: 'qst_1',
      routine: true,
      freesKey: true,
    },
  ],
  ['kernel.action-described', { changesData: true }],
  ['kernel.action-described', {}],
  ['kernel.cause-stopped', { cause: { type: 'garden.bed', id: 'bed-1' }, stoppedAtMs: 5 }],
] as const)('it reads the fields of %s %o', (kind, stored) => {
  const read: unknown = parseActionClear(kind, stored);

  expect(read).toStrictEqual(stored);
});

test('it drops a field it does not know, at every level', () => {
  const clear = parseActionClear('kernel.cause-stopped', {
    cause: { type: 'garden.bed', id: 'bed-1', stale: true },
    stoppedAtMs: 5,
    stale: true,
  });

  expect(clear).toStrictEqual({ cause: { type: 'garden.bed', id: 'bed-1' }, stoppedAtMs: 5 });
});

test.each([
  ['kernel.action-started', { operation: 'garden.plant' }, 'actorID'],
  [
    'kernel.action-started',
    {
      operation: 'garden.plant',
      actorID: 'owner',
      work: null,
      cause: [],
      onlyUses: [{ type: 'garden.bed' }],
      inputDigest: 'digest-1',
      askedAtMs: 5,
    },
    'onlyUses.0.in',
  ],
  [
    'kernel.action-ruled',
    { position: 0, check: 'new', phase: 'commit', ruling: 'perhaps' },
    'ruling',
  ],
  ['kernel.action-settled', { state: 'done' }, 'reads'],
  ['kernel.action-described', { changesData: 'yes' }, 'changesData'],
  ['kernel.cause-stopped', { cause: { type: 'garden.bed' }, stoppedAtMs: 5 }, 'cause.id'],
] as const)('it refuses %s with %o, and names the field', (kind, stored, field) => {
  expect(() => parseActionClear(kind, stored)).toThrowWithMessage(
    UnreadableEventError,
    `${kind} has no usable ${field}`,
  );
});
