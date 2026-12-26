import { expect, test } from 'bun:test';
import { pickAccountUses } from './pick-account-uses.ts';

test('it holds a run to the accounts given, and to none of a type it was given none of', () => {
  const work = { type: 'mail.account', id: 'work' };

  expect(pickAccountUses([work], ['mail.account', 'bank.account'])).toStrictEqual([
    { type: 'mail.account', in: ['work'] },
    { type: 'bank.account', in: [] },
  ]);
});
