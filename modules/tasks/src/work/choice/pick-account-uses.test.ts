import { expect, test } from 'bun:test';
import { pickAccountUses } from './pick-account-uses.ts';

test('it holds a run to the accounts given, and to none of a type that came later', () => {
  const work = { type: 'mail.account', id: 'work' };
  const home = { type: 'mail.account', id: 'home' };
  const bank = { type: 'bank.account', id: 'joint' };

  expect(pickAccountUses([work], [work, home, bank])).toStrictEqual([
    { type: 'mail.account', in: ['work'] },
    { type: 'bank.account', in: [] },
  ]);
});
