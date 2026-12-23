import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseSealedValue } from './parse-sealed-value.ts';

test('it returns the value', () => {
  const opened = { kind: 'present', payload: { value: 'trowel-token-1', label: 7 } } as const;

  expect(parseSealedValue('locker.secret-stored', opened)).toBe('trowel-token-1');
});

test.each([{ label: 'seed shop' }, { value: 7, label: 'seed shop' }])(
  'it refuses %o, and names the kind and the field',
  (payload) => {
    expect(() =>
      parseSealedValue('locker.secret-stored', { kind: 'present', payload }),
    ).toThrowWithMessage(UnreadableEventError, 'locker.secret-stored has no usable value');
  },
);

test('it refuses a damaged payload', () => {
  expect(() =>
    parseSealedValue('locker.secret-stored', { kind: 'damaged', detail: 'the seal is broken' }),
  ).toThrowWithMessage(Error, 'the stored secret is damaged: the seal is broken');
});
