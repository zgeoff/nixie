import type { SavedPage } from '../state/read-view.ts';

// The page of a tab as page checks name it, so a password typed on one page holds no later one.
export function toPageName(view: Pick<SavedPage, 'page' | 'tab'>): string {
  return `${view.tab}.${String(view.page)}`;
}
