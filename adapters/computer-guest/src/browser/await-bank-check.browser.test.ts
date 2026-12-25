import { expect, test } from 'bun:test';
import type { Clock } from '@zgeoff/std';
import { systemClock } from '@zgeoff/std';
import { startTestBrowser } from '../test-utils/start-test-browser.ts';
import type { TestPages } from '../test-utils/start-test-site.ts';
import { awaitBankCheck } from './await-bank-check.ts';

async function setupTest() {
  const pages: TestPages = {
    '/pay': (_request, port) =>
      new Response(
        `<h1>Paying</h1><iframe id="bank" width="300" height="300" src="https://bank.example:${String(port)}/bank"></iframe><iframe width="20" height="20" src="https://count.example:${String(port)}/bank"></iframe>`,
        { headers: { 'Content-Type': 'text/html; charset=utf-8' } },
      ),
    '/bank': '<p>Confirm it is you</p>',
  };

  const browser = await startTestBrowser({ pages });

  await browser.open('/pay');

  const page = browser.state.tabs.get('t1')?.page;

  return {
    bank: `https://bank.example:${String(browser.site.port)}`,
    dropBank: () => page?.evaluate("document.querySelector('#bank').remove()"),
    wait: (allowed: readonly string[], limitMs: number, clock: Clock = systemClock) =>
      page === undefined
        ? Promise.reject(new Error('no tab is open'))
        : awaitBankCheck(page, allowed, {
            settleMs: 1,
            limitMs,
            clock,
            signal: new AbortController().signal,
          }),
  };
}

test('it waits for a bank check to end and reports that it passed', async () => {
  const ctx = await setupTest();

  const sleeps: number[] = [];

  // the bank's frame goes in the first wait after it was seen
  const outcome = await ctx.wait([], 6000, {
    ...systemClock,
    sleep: async (waitMs) => {
      sleeps.push(waitMs);

      if (sleeps.length === 2) {
        await ctx.dropBank();
      }
    },
  });

  expect(outcome).toBe('passed');
});

test('it reports a bank check that stayed past the wait', async () => {
  const ctx = await setupTest();
  const outcome = await ctx.wait([], 500);

  expect(outcome).toBe('timeout');
});

test('it counts no frame that nixie filled a card into, and no small one, as a check', async () => {
  const ctx = await setupTest();
  const outcome = await ctx.wait([ctx.bank], 500);

  expect(outcome).toBe('none');
});
