import { expect, test } from 'bun:test';
import { pickTaskAccounts } from './pick-task-accounts';

test.each([
  { title: 'no account', pins: [], expected: { accounts: null, lostHolds: [] } },
  {
    title: 'the same accounts for each tool',
    pins: [
      {
        tool: 'gmail.read',
        accounts: [
          { shortID: 'k7', accountID: 'conn-work' },
          { shortID: 'm2', accountID: 'conn-home' },
        ],
      },
      {
        tool: 'gmail.search',
        accounts: [
          { shortID: 'm2', accountID: 'conn-home' },
          { shortID: 'k7', accountID: 'conn-work' },
        ],
      },
    ],
    expected: { accounts: ['conn-work', 'conn-home'], lostHolds: [] },
  },
  {
    title: 'every account that is on, beside a tool that used any',
    pins: [
      {
        tool: 'gmail.read',
        accounts: [
          { shortID: 'k7', accountID: 'conn-work' },
          { shortID: 'm2', accountID: 'conn-home' },
        ],
      },
      { tool: 'drive.read', accounts: null },
    ],
    expected: { accounts: ['conn-work', 'conn-home'], lostHolds: [] },
  },
  {
    title: 'no account at all for its only tool',
    pins: [{ tool: 'gmail.read', accounts: [] }],
    expected: { accounts: [], lostHolds: [] },
  },
  {
    title: 'fewer accounts for one tool',
    pins: [
      { tool: 'gmail.read', accounts: [{ shortID: 'k7', accountID: 'conn-work' }] },
      {
        tool: 'gmail.search',
        accounts: [
          { shortID: 'k7', accountID: 'conn-work' },
          { shortID: 'm2', accountID: 'conn-home' },
        ],
      },
      { tool: 'gmail.send', accounts: [] },
    ],
    expected: {
      accounts: ['conn-work', 'conn-home'],
      lostHolds: [
        'the accounts of each tool (gmail.read: k7; gmail.search: k7, m2; gmail.send: none), because all the tools of a task share its accounts',
      ],
    },
  },
  {
    title: 'one account, beside a tool that used any',
    pins: [
      { tool: 'gmail.read', accounts: [{ shortID: 'k7', accountID: 'conn-work' }] },
      { tool: 'drive.read', accounts: null },
    ],
    expected: {
      accounts: ['conn-work', 'conn-home'],
      lostHolds: [
        'the accounts of each tool (gmail.read: k7; drive.read: any), because all the tools of a task share its accounts',
      ],
    },
  },
  {
    title: 'an account that is gone',
    pins: [{ tool: 'gmail.read', accounts: [{ shortID: 'p9', accountID: null }] }],
    expected: {
      accounts: [],
      lostHolds: ["the account p9, which didn't come over or is turned off"],
    },
  },
  {
    title: 'accounts of which one is gone and one is off',
    pins: [
      {
        tool: 'gmail.read',
        accounts: [
          { shortID: 'k7', accountID: 'conn-work' },
          { shortID: 'p9', accountID: null },
          { shortID: 'q4', accountID: 'conn-off' },
        ],
      },
    ],
    expected: {
      accounts: ['conn-work'],
      lostHolds: ["the accounts p9, q4, which didn't come over or are turned off"],
    },
  },
])('it picks the accounts of a task that v1 held to $title', (row) => {
  const picked = pickTaskAccounts(row.pins, new Set(['conn-work', 'conn-home']));

  expect(picked).toStrictEqual(row.expected);
});
