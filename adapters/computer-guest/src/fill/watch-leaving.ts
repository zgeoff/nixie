import type { Tab } from '../browser/types.ts';
import type { FillNews } from '../daemon/types.ts';

export interface LeavingWatch {
  readonly sendNews: (news: FillNews) => void;
}

// Marks the page of a tab as one that holds a typed value, and tells nixie when the tab leaves it.
export function watchLeaving(tab: Tab, watch: LeavingWatch): void {
  const place = { tab: tab.id, page: tab.documents };

  tab.typedOn = tab.documents;

  tab.onLeft = () => {
    watch.sendNews({ ...place, news: 'left' });
  };
}
