import { expect, test } from 'bun:test';
import { SecretRefusedError } from '../secret-refused-error.ts';
import { createPassword } from './create-password.ts';

test('it makes 24 characters with symbols when the site states no rules', () => {
  const password = createPassword({});

  expect([password.length, /[^A-Za-z0-9]/u.test(password)]).toStrictEqual([24, true]);
});

test('it makes no symbol when the rules forbid symbols', () => {
  const passwords = Array.from({ length: 50 }, () => createPassword({ symbols: false }));

  expect(passwords).toSatisfyAll((password: string) => /^[A-Za-z0-9]{24}$/u.test(password));
});

test('it makes a password no longer than the stated maximum', () => {
  expect(createPassword({ maxLength: 12 })).toHaveLength(12);
});

test('it makes 24 characters for a site that takes more', () => {
  expect(createPassword({ maxLength: 64 })).toHaveLength(24);
});

test('it makes a lowercase letter, an uppercase letter and a digit in every password', () => {
  const passwords = Array.from({ length: 50 }, () => createPassword({ maxLength: 8 }));

  expect(passwords).toSatisfyAll(
    (password: string) =>
      /[a-z]/u.test(password) && /[A-Z]/u.test(password) && /[0-9]/u.test(password),
  );
});

test('it makes no characters that look alike', () => {
  const passwords = Array.from({ length: 200 }, () => createPassword({}));

  expect(passwords).toSatisfyAll((password: string) => !/[lIO01]/u.test(password));
});

test('it makes a different password each time', () => {
  expect(createPassword({})).not.toBe(createPassword({}));
});

test.each([7, 65, 12.5, Number.NaN])('it refuses a longest length of %p', (maxLength) => {
  expect(() => createPassword({ maxLength })).toThrowWithMessage(
    SecretRefusedError,
    'nixie makes a password for a site that takes 8 to 64 characters',
  );
});
