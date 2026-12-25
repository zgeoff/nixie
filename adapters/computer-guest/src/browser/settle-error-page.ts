import { toSettledResult } from '@zgeoff/std';
import type { Tab } from './types.ts';

const ERROR_PAGE_LIMIT_MS = 5000;

// Chromium commits an error page after a load it refused, and a navigation that starts before the
// commit is interrupted by it.
export async function settleErrorPage(tab: Tab): Promise<void> {
  await toSettledResult(
    tab.page.waitForURL((url) => url.protocol === 'chrome-error:', {
      timeout: ERROR_PAGE_LIMIT_MS,
    }),
  );
}
