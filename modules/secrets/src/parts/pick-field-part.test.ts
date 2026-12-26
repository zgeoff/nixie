import { expect, test } from 'bun:test';
import { SecretRefusedError } from '../secret-refused-error.ts';
import { pickFieldPart } from './pick-field-part.ts';

function setupTest() {
  return {
    placement: {
      parts: { serial: { hide: 'as-text' }, pin: { hide: 'as-lone-digits' } },
    } as const,
  };
}

test('it reads the one part that a field names', () => {
  const ctx = setupTest();
  const part = pickFieldPart(ctx.placement, 'pin');

  expect([part.hide, part.readText('{"serial":"shed-pass-71","pin":"4821"}')]).toStrictEqual([
    'as-lone-digits',
    '4821',
  ]);
});

test('it reads the whole of a value with no parts', () => {
  const part = pickFieldPart({}, undefined);

  expect([part.hide, part.readText('sow-deep-at-dawn')]).toStrictEqual([
    'as-text',
    'sow-deep-at-dawn',
  ]);
});

test('it refuses a part named for a value with none', () => {
  expect(() => pickFieldPart({}, 'pin')).toThrow(SecretRefusedError);
});

test.each([
  ['names no part', undefined],
  ['names an unknown part', 'shelf'],
  ['names what every object has', 'constructor'],
])('it refuses a field that %s', (_name, part) => {
  const ctx = setupTest();

  expect(() => pickFieldPart(ctx.placement, part)).toThrow('name one of its parts');
});

test('it refuses a value that isn’t exactly its parts, and repeats none of it', () => {
  const ctx = setupTest();
  const part = pickFieldPart(ctx.placement, 'pin');

  expect(() => part.readText('{"serial":"shed-pass-71"}')).toThrowWithMessage(
    SecretRefusedError,
    'this secret does not hold exactly the parts it should',
  );
});
