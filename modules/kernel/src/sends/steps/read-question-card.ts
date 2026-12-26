import { isUnreadableRecord } from '../../act/is-unreadable-record.ts';
import type { DrawnCard, KernelWriteTx } from '../../kernel-parts.ts';
import type { ActionID } from '../../types.ts';
import type { SendsDeps } from '../types.ts';

const UNDRAWN: DrawnCard = { description: { kind: 'failed' }, contacts: null, reads: [] };

// Draws the action again for a question a send raises. An erased or unreadable input leaves nothing
// to draw, and so does a damaged record, because a forget can raise the question and must go on. One
// whose operation has gone shows the words the action kept.
export async function readQuestionCard(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  actionID: ActionID,
): Promise<DrawnCard> {
  try {
    return await drawCard(ktx, deps, actionID);
  } catch (error) {
    if (isUnreadableRecord(error)) {
      return UNDRAWN;
    }

    throw error;
  }
}

async function drawCard(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  actionID: ActionID,
): Promise<DrawnCard> {
  const actions = deps.parts().actions;

  const stored = await actions.readInput(ktx, actionID);

  if (stored.kind !== 'present' && stored.kind !== 'gone') {
    return UNDRAWN;
  }

  const input = stored.kind === 'present' ? stored.input : null;

  return actions.redraw(ktx, actionID, input);
}
