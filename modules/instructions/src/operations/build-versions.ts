import type { Operation } from '@heynixie/kernel';
import { done, refuse } from '@heynixie/kernel';
import type { z } from 'zod';
import { PROMPT_SUBJECT_TYPE } from '../constants.ts';
import {
  readRefusalSchema,
  versionsInputSchema,
  versionsOutputSchema,
} from '../schema/constants.ts';
import type { ReadRefusal } from '../schema/constants.ts';
import { readHeldPrompt } from '../state/read-held-prompt.ts';
import { readPromptVersion } from '../state/read-prompt-version.ts';
import { READ_IMPACT } from './constants.ts';
import { describePrompt } from './describe-prompt.ts';
import { describeReadRefusal } from './describe-read-refusal.ts';
import { listReadableNames } from './list-readable-names.ts';
import { readPromptTarget } from './read-prompt-target.ts';
import type { InstructionsParts, InstructionsScope } from './types.ts';

export function buildVersions(
  parts: InstructionsParts,
): Operation<
  InstructionsScope,
  z.infer<typeof versionsInputSchema>,
  z.infer<typeof versionsOutputSchema>,
  ReadRefusal
> {
  return {
    toolName: 'instructions_versions',
    description: [
      'Returns each saved version of a prompt, oldest first, with who made it, when and why.',
      'Use it to find a version before reading older text with instructions_read.',
      'It returns no version for built-in text that has never been edited.',
    ].join(' '),
    input: versionsInputSchema.extend({
      prompt: parts.promptField,
      agentID: parts.agentIDField.exactOptional(),
    }),
    output: versionsOutputSchema,
    refusal: readRefusalSchema,
    describeRefusal: describeReadRefusal,
    impact: () => READ_IMPACT,
    describe: (input) => ({
      sentence: `Read the versions of ${describePrompt(input.prompt)}`,
      fields: [],
    }),
    apply: async (tx, input) => {
      const names = listReadableNames(parts);

      if (!names.includes(input.prompt)) {
        return refuse({ kind: 'no-prompt', prompts: names });
      }

      const target = await readPromptTarget(tx, parts, input, tx.action);

      if (target === null) {
        return refuse({ kind: 'no-agent' });
      }

      const held = await readHeldPrompt(tx, parts, target.prompt, target.agentID);

      if (held === null) {
        return done({ versions: [] });
      }

      const heads = await parts.versions.history(tx, {
        type: PROMPT_SUBJECT_TYPE,
        id: held.itemID,
      });

      const versions = [];

      for (const head of heads) {
        const body = await readPromptVersion(tx, parts, held, head.version);

        versions.push({
          version: head.version,
          atMs: head.atMs,
          actorID: head.actorID,
          reason: body?.reason ?? null,
          isForgotten: head.isForgotten,
        });
      }

      return done({ versions });
    },
  };
}
