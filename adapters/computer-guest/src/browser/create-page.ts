import type { Page } from 'playwright-core';
import type { BrowserState } from './types.ts';

// Opens a blank page that is not taken for one that a person opened.
export async function createPage(state: BrowserState): Promise<Page> {
  state.isOpening = true;

  try {
    return await state.context.newPage();
  } finally {
    state.isOpening = false;
  }
}
