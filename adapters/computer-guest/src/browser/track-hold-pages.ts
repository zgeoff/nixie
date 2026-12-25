import { ignoreRejection } from '@zgeoff/std';
import type { Page } from 'playwright-core';
import type { OriginLog } from '../takeover/make-origin-log.ts';
import { createTab } from './create-tab.ts';
import type { BrowserState } from './types.ts';

// Playwright's focus emulation makes Chromium report every tab as visible, so a tab switch fires no
// event and a page's visibility says nothing: every page load of a tab counts. Addresses come from
// the browser, never from a page.
export function trackHoldPages(state: BrowserState, originLog: OriginLog): void {
  const watchPage = (page: Page): void => {
    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame()) {
        originLog.record(frame.url());
      }
    });
  };

  for (const page of state.context.pages()) {
    watchPage(page);
  }

  state.context.on('page', (page) => {
    watchPage(page);

    if (originLog.isOpen() && !state.isOpening) {
      ignoreRejection(createTab(state, page), 'the page closed before it was a tab');

      originLog.record(page.url());
    }
  });
}
