import type { Page } from 'playwright-core';
import { createPage } from './create-page.ts';
import type { BrowserState } from './types.ts';

// Closes a page. A browser with a window ends with its last page, and takes its session cookies
// along, so a blank page takes the place of the last one first.
export async function closePage(state: BrowserState, page: Page): Promise<void> {
  if (state.context.pages().length === 1) {
    await createPage(state);
  }

  await page.close();
}
