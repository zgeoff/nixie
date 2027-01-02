import { expect, test } from 'bun:test';
import { pickAccountIssues } from './pick-account-issues.ts';

function setupTest() {
  return {
    working: {
      accountID: 'acc-1',
      shortID: 'gac_1',
      isOn: true,
      state: 'working',
      keepsFailing: false,
    } as const,
  };
}

test.each([
  { title: 'works', changed: {} },
  { title: 'is off though its sign-in ended', changed: { isOn: false, state: 'ended' } },
] as const)('it finds no issue with an account that $title', (row) => {
  const ctx = setupTest();

  expect(pickAccountIssues([{ ...ctx.working, ...row.changed }])).toStrictEqual({ isReady: true });
});

test.each([
  {
    title: 'a sign-in that ended, which only you can fix',
    changed: { state: 'ended' },
    text: 'The Google account gac_1 needs a new sign-in.',
    needsUser: true,
  },
  {
    title: 'a sign-in that fails',
    changed: { state: 'failing' },
    text: 'The Google account gac_1 stopped working.',
    needsUser: false,
  },
  {
    title: 'checks that keep failing',
    changed: { keepsFailing: true },
    text: 'The Google account gac_1 keeps failing.',
    needsUser: false,
  },
] as const)('it finds an issue for $title', (row) => {
  const ctx = setupTest();

  expect(pickAccountIssues([{ ...ctx.working, ...row.changed }])).toStrictEqual({
    isReady: false,
    issues: [{ key: 'acc-1', text: row.text, needsUser: row.needsUser }],
  });
});
