import { expect, test } from 'bun:test';
import { findSecretPayload } from './find-secret-payload.ts';

test('it returns what a version seals', () => {
  const opened = {
    kind: 'present',
    payload: { value: 'trowel-token-1', label: 'seed shop' },
  } as const;

  expect(findSecretPayload('locker.secret-stored', opened)).toStrictEqual({
    value: 'trowel-token-1',
    label: 'seed shop',
    shortID: null,
    sealed: null,
    signingKey: null,
  });
});

test.each([
  ['nothing', undefined],
  ['an erased version', { kind: 'erased', why: null }],
  ['a damaged version', { kind: 'damaged', detail: 'the seal is broken' }],
] as const)('it returns null for %s', (_name, opened) => {
  expect(findSecretPayload('locker.secret-stored', opened)).toBeNull();
});
