import { toSettledResult } from '@zgeoff/std';
import { ACTION_LIMIT_MS } from './constants.ts';
import type { Tab } from './types.ts';

const POLL_MS = 250;
const ROUND_LIMIT = 100;

// Waits until the page has loaded, has no fetch under way, and its text reads the same twice in a
// row. A page that never goes quiet goes on after the limit. The limit starts again on a new page,
// and a page load that is under way doesn't count towards it.
export async function awaitSettledPage(tab: Tab, quietMs: number): Promise<void> {
  const state = { waitedMs: 0, text: '' };

  for (let round = 0; round < ROUND_LIMIT && state.waitedMs < quietMs; round += 1) {
    const documents = tab.documents;

    await toSettledResult(tab.page.waitForLoadState('load', { timeout: ACTION_LIMIT_MS }));

    const text = await readText(tab);

    const isLoading = tab.pendingLoads > 0;

    if (text !== '' && text === state.text && !isLoading && tab.pendingFetches === 0) {
      return;
    }

    if (documents !== tab.documents) {
      state.waitedMs = 0;
    } else if (!isLoading) {
      state.waitedMs += POLL_MS;
    }

    state.text = text;

    const waited = await toSettledResult(tab.page.waitForTimeout(POLL_MS));

    if (waited.status === 'rejected') {
      return;
    }
  }
}

// The page's text behind a mark, so that an empty page reads as something.
async function readText(tab: Tab): Promise<string> {
  try {
    const text: unknown = await tab.page.evaluate("document.body ? document.body.innerText : ''");

    return `:${String(text)}`;
  } catch {
    return '';
  }
}
