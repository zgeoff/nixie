import { expect, test } from 'bun:test';
import { pickTaskAccounts } from './pick-task-accounts.ts';

test.each([
  { title: 'every account when none is named', asked: null, ids: ['acc-1', 'acc-2'] },
  { title: 'none for an empty list', asked: [], ids: [] },
  { title: 'an account by its name', asked: ['home@orchard.test'], ids: ['acc-2'] },
  { title: 'an account by its ID', asked: ['acc-1'], ids: ['acc-1'] },
  { title: 'one named both ways once', asked: ['acc-1', 'work@orchard.test'], ids: ['acc-1'] },
])('it gives $title', (row) => {
  const work = { type: 'mail.account', id: 'acc-1', name: 'work@orchard.test' };
  const home = { type: 'mail.account', id: 'acc-2', name: 'home@orchard.test' };

  expect(pickTaskAccounts(row.asked, [work, home], [])).toStrictEqual({
    kind: 'accounts',
    accounts: row.ids.map((id) => ({ type: 'mail.account', id })),
  });
});

test('it takes a name that two accounts have for neither, and tells them apart by their IDs', () => {
  const mail = { type: 'mail.account', id: 'acc-1', name: 'work' };
  const calendar = { type: 'calendar.account', id: 'acc-2', name: 'work' };

  expect({
    named: pickTaskAccounts(['work'], [mail, calendar], []),
    byID: pickTaskAccounts(['acc-2'], [mail, calendar], []),
  }).toStrictEqual({
    named: { kind: 'unknown', unknown: ['work'], accounts: ['acc-1', 'acc-2'] },
    byID: { kind: 'accounts', accounts: [{ type: 'calendar.account', id: 'acc-2' }] },
  });
});

test('it keeps back an account that the starter may not use, under its name and its ID', () => {
  const work = { type: 'mail.account', id: 'acc-1', name: 'work@orchard.test' };
  const home = { type: 'mail.account', id: 'acc-2', name: 'home@orchard.test' };
  const onlyUses = [{ type: 'mail.account', in: ['acc-1'] }];

  expect({
    all: pickTaskAccounts(null, [work, home], onlyUses),
    named: pickTaskAccounts(['acc-2', 'home@orchard.test'], [work, home], onlyUses),
  }).toStrictEqual({
    all: { kind: 'accounts', accounts: [{ type: 'mail.account', id: 'acc-1' }] },
    named: {
      kind: 'unknown',
      unknown: ['acc-2', 'home@orchard.test'],
      accounts: ['work@orchard.test'],
    },
  });
});
