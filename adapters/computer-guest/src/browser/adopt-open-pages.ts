import { toSettledResult } from '@zgeoff/std';
import { createTab } from './create-tab.ts';
import type { BrowserState } from './types.ts';

// Makes a tab of every open page that is none yet, such as the blank page a new profile starts
// with, so that nixie can name every tab that the person sees.
export async function adoptOpenPages(state: BrowserState): Promise<void> {
  const named = new Set([...state.tabs.values()].map((tab) => tab.page));

  for (const page of state.context.pages()) {
    if (!named.has(page)) {
      await toSettledResult(createTab(state, page));
    }
  }
}
