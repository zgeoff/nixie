import type { Tab } from './types';

// how often the page is read, and the longest the wait runs before the fill goes on anyway
const quietPollMs = 250;
const quietLimitMs = 3000;

// Waits until the page has no fetch in flight and its text reads the same twice in a row, because a
// checkout recalculates after the card is typed and a change at the click cancels the payment. A
// page that never goes quiet goes on after the limit.
export async function awaitQuietPage(tab: Tab, waitedMs = 0, lastText: string | null = null) {
  const text = await readText(tab);

  if (
    (text !== null && text === lastText && tab.pendingFetches === 0) ||
    waitedMs >= quietLimitMs
  ) {
    return;
  }

  await tab.page.waitForTimeout(quietPollMs);

  await awaitQuietPage(tab, waitedMs + quietPollMs, text);
}

async function readText(tab: Tab): Promise<string | null> {
  const text: unknown = await tab.page
    .evaluate(`document.body ? document.body.innerText : ''`)
    .catch(() => null);

  return typeof text === 'string' ? text : null;
}
