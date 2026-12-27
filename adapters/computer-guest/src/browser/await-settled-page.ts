import { toSettledResult } from '@zgeoff/std';
import { readWithin } from '../screen/read-within.ts';
import type { Tab } from './types.ts';

const POLL_MS = 250;

// the longest wait in all, for a tab that goes from page to page or a page that never ends
const WHOLE_LIMIT_MS = 20_000;

// Waits until the page has loaded, has no fetch under way, and its text reads the same twice in a
// row. A page that never goes quiet goes on after the limit. The limit starts again on a new page,
// and a page load that is under way doesn't count towards it.
export async function awaitSettledPage(
  tab: Tab,
  quietMs: number,
  signal?: AbortSignal,
): Promise<void> {
  const state = { waitedMs: 0, text: '' };
  const startedMs = performance.now();

  while (state.waitedMs < quietMs && performance.now() - startedMs < WHOLE_LIMIT_MS) {
    if (signal?.aborted === true) {
      return;
    }

    const roundMs = performance.now();
    const documents = tab.documents;

    await toSettledResult(
      tab.page.waitForLoadState('load', { timeout: Math.ceil(quietMs - state.waitedMs) }),
    );

    const text = await readText(tab);

    const isLoading = tab.pendingLoads > 0;

    if (text !== '' && text === state.text && !isLoading && tab.pendingFetches === 0) {
      return;
    }

    state.text = text;

    const waited = await toSettledResult(tab.page.waitForTimeout(POLL_MS));

    if (waited.status === 'rejected') {
      return;
    }

    // the browser can tell of the new page only after the wait for it began
    if (documents !== tab.documents) {
      state.waitedMs = isLoading ? 0 : performance.now() - tab.shownAtMs;
    } else if (!isLoading) {
      state.waitedMs += performance.now() - roundMs;
    }
  }
}

// The page's text behind a mark, so that an empty page reads as something.
async function readText(tab: Tab): Promise<string> {
  const text = await readWithin<unknown>(
    tab.page.evaluate("document.body ? document.body.innerText : ''"),
  );

  return typeof text === 'string' ? `:${text}` : '';
}
