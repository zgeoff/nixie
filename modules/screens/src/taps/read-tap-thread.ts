import type { ActionID, WiredRead } from '@heynixie/kernel';
import type { ReadActionThread } from '@heynixie/threads';
import { toTagged } from '@zgeoff/std';
import type { RegionPage } from '../state/read-shown-screen.ts';

// The thread whose action placed the page or, when you placed it, the one whose action published the
// widget. A placing thread that has ended stays the answer, and nobody hears the tap.
export async function readTapThread(
  wired: WiredRead,
  readActionThread: ReadActionThread,
  page: RegionPage,
): Promise<string | null> {
  const placedBy = await readActionThread(wired, toTagged<ActionID>(page.actionID));

  return placedBy ?? readActionThread(wired, toTagged<ActionID>(page.instance.publishActionID));
}
