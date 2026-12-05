import { evaluateIsolated } from '../screen/evaluate-isolated';
import { probeCardHeld } from './probe-card-held';
import type { BrowserState } from './types';

// Whether a window shows a tab that holds a filled card. A tab that shows in a window reports its
// page as visible, so the answer holds whichever window an act aims at. A tab that cannot be read
// counts as shown.
export async function probeCardShown(state: BrowserState): Promise<boolean> {
  for (const tab of state.tabs.values()) {
    if (!(await probeCardHeld(tab))) {
      continue;
    }

    const visibility = await evaluateIsolated(tab.page, 'document.visibilityState').catch(
      () => 'visible',
    );

    if (visibility !== 'hidden') {
      return true;
    }
  }

  return false;
}
