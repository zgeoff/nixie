import { expect, test } from 'bun:test';
import { isForAddress } from './is-for-address.ts';

test.each([
  [
    'it was delivered to, though only in the Bcc',
    { 'header:X-Delivered-To:asText:all': ['<Nixie@mail.example>'] },
  ],
  ['it names', { to: [{ email: 'Nixie@Mail.example' }, { email: 'you@mail.example' }] }],
  ['it does not name, as a list does', { to: [{ email: 'club@lists.example' }] }],
])('it takes a mail for the address that %s', (_name, email) => {
  expect(isForAddress(email, 'nixie@mail.example', ['you@mail.example'])).toBe(true);
});

test.each([
  [
    'was delivered to another address',
    {
      to: [{ email: 'nixie@mail.example' }],
      'header:X-Delivered-To:asText:all': ['you@mail.example'],
    },
  ],
  ['names another identity alone', { cc: [{ email: 'You@mail.example' }] }],
])('it leaves out a mail that %s', (_name, email) => {
  expect(isForAddress(email, 'nixie@mail.example', ['you@mail.example'])).toBe(false);
});
