import { toSettledResult } from '@zgeoff/std';
import { createTab } from './create-tab.ts';
import type { BrowserState } from './types.ts';

// Makes a tab of every open page that is none yet, such as the blank page a new profile starts
// with, so that nixie can name every tab that the person sees.
export async function adoptOpenPages(state: BrowserState): Promise<void> {
  for (const page of state.context.pages()) {
    await toSettledResult(createTab(state, page));
  }
}
