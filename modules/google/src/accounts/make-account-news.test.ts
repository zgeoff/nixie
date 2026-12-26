import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { makeAccountNews } from './make-account-news.ts';
import type { AccountNews } from './make-account-news.ts';

function setupTest() {
  const accountNews = makeAccountNews({ ownerName: 'Wren', breakNoticeMs: 36 * 60 * 60_000 });
  const formatWords = accountNews.formatWords;

  invariant(formatWords !== undefined, 'the news has words');

  return {
    accountNews,
    format: (changed: Partial<AccountNews>) => {
      const value = accountNews.value.parse({
        event: 'broke',
        accountID: 'acc-1',
        state: 'failing',
        why: 'no-answer',
        brokenSinceMs: 1000,
        lastWorkedAtMs: null,
        endsAtMs: null,
        permissions: ['gmail', 'calendar', 'calendar-list', 'drive'],
        failedCalls: 0,
        missedRuns: 0,
        address: null,
        ...changed,
      });

      return formatWords(value);
    },
  };
}

test('it marks the address as text from outside nixie', () => {
  const ctx = setupTest();
  const schema = z.toJSONSchema(ctx.accountNews.value);

  expect(schema.properties?.['address']).toMatchObject({
    anyOf: [{ type: 'string', field: 'outside-text' }, { type: 'null' }],
  });
});

test.each([
  ['denied' as const, 'Google refuses to renew its sign-in, and nixie keeps trying.'],
  ['refused' as const, 'Google refuses to renew its sign-in, and nixie keeps trying.'],
  ['busy' as const, 'Google is too busy to renew its sign-in, and nixie keeps trying.'],
  [
    'no-answer' as const,
    "Google doesn't answer when nixie renews its sign-in, and nixie keeps trying.",
  ],
  [
    'unauthorised' as const,
    'Google refuses its sign-in, though it still renews, and nixie keeps trying.',
  ],
  [null, "nixie can't renew its sign-in, and nixie keeps trying."],
])('it gives %s as the reason of a break', (why, expected) => {
  const ctx = setupTest();
  const words = ctx.format({ why });

  expect(words).toContain(expected);
});

test('it says so when nixie does not know when an account last worked', () => {
  const ctx = setupTest();
  const words = ctx.format({});

  expect(words).toContain('nixie has no record of when it last worked.');
});

test.each([
  [
    ['gmail' as const, 'calendar' as const, 'calendar-list' as const],
    "The gmail_ and calendar_ tools don't work for it now.",
  ],
  [['drive' as const], "The drive_ tools don't work for it now."],
  [[], 'It holds back no tool.'],
])('it names the tools that %j holds back', (permissions, expected) => {
  const ctx = setupTest();
  const words = ctx.format({ state: 'ended', permissions });

  expect(words).toContain(expected);
});

test.each([['broke' as const], ['still-broken' as const]])(
  'it names no stopped tool when it tells of a %s account that nixie keeps trying',
  (event) => {
    const ctx = setupTest();
    const words = ctx.format({ event, state: 'failing' });

    expect(words).not.toContain('tool');
  },
);

test('it says how long an account has been broken when it tells of it again', () => {
  const ctx = setupTest();
  const words = ctx.format({ event: 'still-broken' });

  expect(words).toStartWith("A Google account still doesn't work after 36 hours.");
});

test('it counts one call and several task runs', () => {
  const ctx = setupTest();
  const words = ctx.format({ event: 'works-again', failedCalls: 1, missedRuns: 3 });

  expect(words).toBe(
    "A Google account works again. While it didn't, 1 call failed and 3 task runs went without it.",
  );
});
