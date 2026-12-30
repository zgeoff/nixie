import type { Operation } from '@heynixie/kernel';
import { done } from '@heynixie/kernel';
import type { z } from 'zod';
import { editInputSchema, previewOutputSchema } from '../schema/constants.ts';
import type { EditInput } from '../schema/constants.ts';
import { collectShapeIssues } from './collect-shape-issues.ts';
import { READ_IMPACT } from './constants.ts';
import { describePrompt } from './describe-prompt.ts';
import { describeSafety } from './describe-safety.ts';
import { readEdit } from './read-edit.ts';
import { readPromptTarget } from './read-prompt-target.ts';
import { toEditRequest } from './to-edit-request.ts';
import type { InstructionsParts, InstructionsScope } from './types.ts';

// What the card of an edit would say of the safety part, for the words as the user changes them on
// the card. An edit that can't land says nothing here, because its approval says why.
export function buildPreview(
  parts: InstructionsParts,
): Operation<InstructionsScope, EditInput, z.infer<typeof previewOutputSchema>> {
  return {
    description:
      'Says what an edit of a prompt would do to its safety part, without changing the prompt.',
    input: editInputSchema,
    output: previewOutputSchema,
    content: ['body', 'changes', 'append', 'reason'],

    // The page asks while the user still types, and nobody sent these words yet, so the log keeps none.
    secret: { input: ['body', 'changes', 'append', 'reason'] },
    check: (input, tx) =>
      collectShapeIssues(input, parts.isOwner(tx.action.actor), parts.threads !== undefined),
    impact: () => READ_IMPACT,
    describe: (input) => ({
      sentence: `Check an edit of ${describePrompt(input.prompt)}`,
      fields: [],
    }),
    apply: async (tx, input) => {
      const target = await readPromptTarget(tx, parts, input, tx.action);

      if (target === null) {
        return done({ safety: null });
      }

      const read = await readEdit(tx, parts, toEditRequest(input), target);

      return done({
        safety: read.edit.kind === 'edited' ? describeSafety(read.edit.safety) : null,
      });
    },
  };
}
