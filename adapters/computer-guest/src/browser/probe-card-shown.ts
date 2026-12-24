import { evaluateIsolated } from '../screen/evaluate-isolated.ts';
import { probeCardHeld } from './probe-card-held.ts';
import type { BrowserState } from './types.ts';

// Whether a window shows a tab that holds a filled card. A tab that shows in a window reports its
// page as visible, so the answer holds whichever window an act aims at. A tab that can't be read
// counts as shown.
export async function probeCardShown(state: BrowserState | null): Promise<boolean> {
  for (const tab of state?.tabs.values() ?? []) {
    const isHeld = await probeCardHeld(tab);

    if (isHeld && (await readVisibility(tab.page)) !== 'hidden') {
      return true;
    }
  }

  return false;
}

async function readVisibility(page: Parameters<typeof evaluateIsolated>[0]): Promise<unknown> {
  try {
    return await evaluateIsolated(page, 'document.visibilityState');
  } catch {
    return 'visible';
  }
}
