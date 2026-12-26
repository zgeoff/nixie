import type { Operation } from '@heynixie/kernel';
import { done, refuse } from '@heynixie/kernel';
import type { z } from 'zod';
import { readInputSchema, readOutputSchema, readRefusalSchema } from '../schema/constants.ts';
import type { ReadOutput, ReadRefusal } from '../schema/constants.ts';
import { readHeldPrompt } from '../state/read-held-prompt.ts';
import { readPromptVersion } from '../state/read-prompt-version.ts';
import { buildReadOutput } from './build-read-output.ts';
import { READ_IMPACT } from './constants.ts';
import { describePrompt } from './describe-prompt.ts';
import { describeReadRefusal } from './describe-read-refusal.ts';
import { listReadableNames } from './list-readable-names.ts';
import type { InstructionsParts, InstructionsScope } from './types.ts';

export function buildRead(
  parts: InstructionsParts,
): Operation<InstructionsScope, z.infer<typeof readInputSchema>, ReadOutput, ReadRefusal> {
  return {
    toolName: 'instructions_read',
    description: [
      'Reads your persona, or one of the prompts that say how you work, and returns its version with each part: the built-in text, the text of {{ owner.name }} in its place, and the values that the part may name.',
      'Use it before instructions_edit, or when {{ owner.name }} asks how you are told to behave.',
      'A part may name the values listed with it, in double curly braces, and no others.',
    ].join(' '),
    input: readInputSchema.extend({ prompt: parts.promptField }),
    output: readOutputSchema,
    refusal: readRefusalSchema,
    describeRefusal: describeReadRefusal,
    impact: () => READ_IMPACT,
    describe: (input) => ({
      sentence: `Read ${describePrompt(input.prompt)}`,
      fields:
        input.version === undefined ? [] : [{ label: 'Version', value: String(input.version) }],
    }),
    apply: async (tx, input) => {
      const names = listReadableNames(parts);

      if (!names.includes(input.prompt)) {
        return refuse({ kind: 'no-prompt', prompts: names });
      }

      const held = await readHeldPrompt(tx, parts, input.prompt);

      if (input.version === undefined) {
        return done(
          buildReadOutput(parts.registry, {
            prompt: input.prompt,
            version: held?.version ?? null,
            body: held?.body ?? null,
          }),
        );
      }

      const body = held === null ? null : await readPromptVersion(tx, parts, held, input.version);

      return body === null
        ? refuse({ kind: 'no-version', current: held?.version ?? null })
        : done(
            buildReadOutput(parts.registry, {
              prompt: input.prompt,
              version: input.version,
              body,
            }),
          );
    },
  };
}
