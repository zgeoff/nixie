import { expect, test } from 'bun:test';
import { PlaceRefusedError } from '@heynixie/kernel';
import { isRuledOut } from './is-ruled-out.ts';

test.each([
  ['a refusal that stands', new PlaceRefusedError('https://speech.test', 'a rule denies it'), true],
  [
    'a refusal that may clear',
    new PlaceRefusedError('https://speech.test', 'its name did not resolve', { canClear: true }),
    false,
  ],
  ['a drop of the service', new Error('the service closed the socket'), false],
  ['no error', undefined, false],
])('it tells whether nixie refused the connection for %s', (_name, error, expected) => {
  expect(isRuledOut(error)).toBe(expected);
});

test('it finds a refusal that was wrapped twice', () => {
  const denied = new PlaceRefusedError('https://speech.test', 'a rule denies it');
  const cut = new Error('the socket failed', { cause: denied });

  expect(isRuledOut(new Error('the session ended', { cause: cut }))).toBeTrue();
});
