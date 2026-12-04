import type { Page } from 'playwright-core';
import type { BrowserState } from './types';

// Opens a page that no tool owns, so the browser does not adopt it as a tab a person opened
export async function createPage(state: BrowserState): Promise<Page> {
  state.isOpening = true;

  try {
    return await state.context.newPage();
  } finally {
    state.isOpening = false;
  }
}
