import { expect, test } from 'bun:test';
import { findAbsentProjection } from './find-absent-projection.ts';

test.each([
  ['an installed projection', [{ owner: 'notes', name: 'items' }], ['notes.written'], undefined],
  ['an absent projection that read another kind', [], ['tasks.added'], undefined],
  [
    'an absent projection that read an erased kind',
    [],
    ['notes.written'],
    { owner: 'notes', name: 'items', kind: 'notes.written' },
  ],
] as const)('#findAbsentProjection answers %s', (_name, installed, kinds, expected) => {
  const ledger = [{ owner: 'notes', name: 'items', kinds: ['notes.written'] }];

  const projections = installed.map((entry) => ({
    ...entry,
    version: '1',
    kinds: ['notes.written'],
    reset: () => Promise.resolve(),
    apply: () => Promise.resolve(),
    forget: () => Promise.resolve(),
  }));

  expect(findAbsentProjection(ledger, projections, kinds)).toStrictEqual(expected);
});
