import type { BrowserState } from './types.ts';

// Whether a page of the browser holds a value that nixie typed, or a tab has only just left one.
export function hasTypedValue(state: Pick<BrowserState, 'leavingPages' | 'tabs'>): boolean {
  return state.leavingPages > 0 || [...state.tabs.values()].some((tab) => tab.typedOn !== null);
}
