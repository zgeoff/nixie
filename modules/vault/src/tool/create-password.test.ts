import { expect, test } from 'bun:test';
import { createPassword } from './create-password';

test('it makes 24 characters with symbols when the site states no rules', () => {
  const password = createPassword(undefined);

  expect([password.length, /[^A-Za-z0-9]/u.test(password)]).toStrictEqual([24, true]);
});

test('it makes no symbol when the rules forbid symbols', () => {
  const passwords = Array.from({ length: 50 }, () => createPassword({ symbols: false }));

  expect(passwords.every((password) => /^[A-Za-z0-9]{24}$/u.test(password))).toBe(true);
});

test('it makes a password no longer than the stated maximum', () => {
  expect(createPassword({ maxLength: 12 })).toHaveLength(12);
});

test('it makes a lowercase letter, an uppercase letter and a digit in every password', () => {
  const passwords = Array.from({ length: 50 }, () => createPassword({ maxLength: 8 }));

  expect(
    passwords.every(
      (password) => /[a-z]/u.test(password) && /[A-Z]/u.test(password) && /[0-9]/u.test(password),
    ),
  ).toBe(true);
});

test('it makes a different password each time', () => {
  expect(createPassword(undefined)).not.toBe(createPassword(undefined));
});
