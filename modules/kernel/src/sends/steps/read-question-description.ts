import type { KernelWriteTx } from '../../kernel-parts.ts';
import type { ActionID, Question } from '../../types.ts';
import type { SendsDeps } from '../types.ts';

// Draws the action again for a question a send raises. An erased input leaves nothing to draw.
export async function readQuestionDescription(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  actionID: ActionID,
): Promise<Question['description']> {
  const actions = deps.parts().actions;

  const stored = await actions.readInput(ktx, actionID);

  if (stored.kind === 'gone') {
    return actions.redraw(ktx, actionID, null);
  }

  return stored.kind === 'present'
    ? actions.redraw(ktx, actionID, stored.input)
    : { kind: 'failed' };
}
