import type { DrawnCard, KernelWriteTx } from '../../kernel-parts.ts';
import type { ActionID } from '../../types.ts';
import type { SendsDeps } from '../types.ts';

// Draws the action again for a question a send raises. An erased or unreadable input leaves nothing
// to draw, and one whose operation has gone shows the words the action kept.
export async function readQuestionCard(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  actionID: ActionID,
): Promise<DrawnCard> {
  const actions = deps.parts().actions;

  const stored = await actions.readInput(ktx, actionID);

  if (stored.kind !== 'present' && stored.kind !== 'gone') {
    return { description: { kind: 'failed' }, contacts: null, reads: [] };
  }

  const input = stored.kind === 'present' ? stored.input : null;

  return actions.redraw(ktx, actionID, input);
}
