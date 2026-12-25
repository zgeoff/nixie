import { expect, test } from 'bun:test';
import { startTestBrowser } from '../test-utils/start-test-browser.ts';
import { evaluateIsolated } from './evaluate-isolated.ts';

function setupTest() {
  return startTestBrowser({
    pages: {
      '/': '<title>Seeds</title><script>Object.defineProperty(window, "innerHeight", { value: 1 }); Object.defineProperty(document, "title", { value: "Other" })</script>',
    },
  });
}

test('it reads the window from outside the page, so a page cannot hide its address bar', async () => {
  const ctx = await setupTest();

  await ctx.open('/');

  const page = ctx.state.tabs.get('t1')?.page;

  const claimed = await page?.evaluate('[window.innerHeight, document.title]');

  const read =
    page === undefined
      ? null
      : await evaluateIsolated(page, '[window.innerHeight, document.title]');

  expect([claimed, read]).toStrictEqual([
    [1, 'Other'],
    [800, 'Seeds'],
  ]);
});
