import { expect, test } from 'bun:test';
import { pickTaskAccounts } from './pick-task-accounts.ts';

test.each([
  { title: 'every account when none is named', asked: null, ids: ['acc-1', 'acc-2'] },
  { title: 'none for an empty list', asked: [], ids: [] },
  { title: 'an account by its name', asked: ['home@orchard.test'], ids: ['acc-2'] },
  { title: 'an account by its ID', asked: ['acc-1'], ids: ['acc-1'] },
  { title: 'one named both ways once', asked: ['acc-1', 'work@orchard.test'], ids: ['acc-1'] },
])('it gives $title', (row) => {
  const work = { type: 'mail.account', id: 'acc-1', name: 'work@orchard.test', connectedAtMs: 1 };
  const home = { type: 'mail.account', id: 'acc-2', name: 'home@orchard.test', connectedAtMs: 2 };

  expect(pickTaskAccounts(row.asked, [work, home], [])).toStrictEqual({
    kind: 'accounts',
    accounts: row.ids.map((id) => ({ type: 'mail.account', id })),
  });
});

test('it takes a name that two accounts have for neither, and tells them apart by their IDs', () => {
  const mail = { type: 'mail.account', id: 'acc-1', name: 'work', connectedAtMs: 1 };
  const calendar = { type: 'calendar.account', id: 'acc-2', name: 'work', connectedAtMs: 2 };

  expect({
    named: pickTaskAccounts(['work'], [mail, calendar], []),
    byID: pickTaskAccounts(['acc-2'], [mail, calendar], []),
  }).toStrictEqual({
    named: { kind: 'unknown', unknown: ['work'], accounts: ['acc-1', 'acc-2'] },
    byID: { kind: 'accounts', accounts: [{ type: 'calendar.account', id: 'acc-2' }] },
  });
});

test('it resolves names and IDs before excluding accounts connected after the request', () => {
  const red = { type: 'post.box', id: 'red', name: 'Letters', connectedAtMs: 1 };
  const blue = { type: 'post.box', id: 'blue', name: 'Letters', connectedAtMs: 2 };
  const other = { ...blue, id: 'Letters', name: 'Other' };

  expect({
    shared: pickTaskAccounts(['Letters'], [red, blue], [], 1),
    original: pickTaskAccounts(['red'], [red, blue], [], 1),
    replacement: pickTaskAccounts(['Letters'], [blue], [], 1),
    shadowed: pickTaskAccounts(['Letters'], [red, other], [], 1),
  }).toStrictEqual({
    shared: { kind: 'unknown', unknown: ['Letters'], accounts: ['red'] },
    original: { kind: 'accounts', accounts: [{ type: 'post.box', id: 'red' }] },
    replacement: { kind: 'unknown', unknown: ['Letters'], accounts: [] },
    shadowed: { kind: 'unknown', unknown: ['Letters'], accounts: ['Letters'] },
  });
});

test('it keeps back an account that the starter may not use, under its name and its ID', () => {
  const work = { type: 'mail.account', id: 'acc-1', name: 'work@orchard.test', connectedAtMs: 1 };
  const home = { type: 'mail.account', id: 'acc-2', name: 'home@orchard.test', connectedAtMs: 2 };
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
