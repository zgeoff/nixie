import type { Tab } from './types';

const settleErrorPageMs = 5000;

// Chromium commits an error page after a load it refused, and a navigation that starts before the
// commit is interrupted by it.
export async function settleErrorPage(tab: Tab): Promise<void> {
  await tab.page
    .waitForURL((url) => url.protocol === 'chrome-error:', { timeout: settleErrorPageMs })
    .catch(() => {});
}
