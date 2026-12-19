import type { KernelWriteTx } from '../../kernel-parts.ts';
import type { ActionID, Question } from '../../types.ts';
import type { SendsDeps } from '../types.ts';

// Draws the action again for a question a send raises. An erased or unreadable input leaves nothing
// to draw, and one whose operation has gone shows the words the action kept.
export async function readQuestionDescription(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  actionID: ActionID,
): Promise<Question['description']> {
  const actions = deps.parts().actions;

  const stored = await actions.readInput(ktx, actionID);

  if (stored.kind !== 'present' && stored.kind !== 'gone') {
    return { kind: 'failed' };
  }

  const input = stored.kind === 'present' ? stored.input : null;

  return actions.redraw(ktx, actionID, input);
}
