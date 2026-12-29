import type { Operation } from '@heynixie/kernel';
import { done } from '@heynixie/kernel';
import { z } from 'zod';
import { isAgentPrompt } from '../prompt/is-agent-prompt.ts';
import { listPromptNames } from '../prompt/list-prompt-names.ts';
import { listOutputSchema } from '../schema/constants.ts';
import type { ListOutput } from '../schema/constants.ts';
import { pickPromptName } from '../state/pick-prompt-name.ts';
import { buildReadOutput } from './build-read-output.ts';
import { READ_IMPACT } from './constants.ts';
import { listReadableNames } from './list-readable-names.ts';
import type { InstructionsParts, InstructionsScope } from './types.ts';

const inputSchema = z.strictObject({});

// It holds no text, so it names no prompt as a source.
export function buildList(
  parts: InstructionsParts,
): Operation<InstructionsScope, Record<string, never>, ListOutput> {
  return {
    toolName: 'instructions_list',
    description: [
      'Lists the prompts that say how you work, each with its version, whether the words {{ owner.name }} approved are in use, and what became of its safety part.',
      'Use it to find the name of a prompt before you read it with instructions_read.',
      'The persona is always there, so it is not in the list.',
    ].join(' '),
    input: inputSchema,
    output: listOutputSchema,
    impact: () => READ_IMPACT,
    describe: () => ({ sentence: 'List the prompts', fields: [] }),
    apply: async (tx) => {
      const here = listPromptNames(parts.registry);

      const held = new Map(parts.listHeld().map((entry) => [pickPromptName(entry.body), entry]));

      const selection = await parts.threads?.listSelections(tx.wired, tx.action);

      return done({
        ...(selection === undefined ? {} : { selection }),
        prompts: listReadableNames(parts)
          .filter((prompt) => !isAgentPrompt(prompt))
          .filter(
            (prompt) => parts.threads !== undefined || prompt !== 'shared' || held.has(prompt),
          )
          .flatMap((prompt) => {
            const found = held.get(prompt);

            const read = buildReadOutput(parts.registry, {
              prompt,
              version: found?.version ?? null,
              body: found?.body ?? null,
            });

            const isHere = here.includes(prompt);

            const hasHistory =
              found !== undefined &&
              parts.threads !== undefined &&
              (prompt === 'session' || prompt === 'task');

            const isEmpty =
              'parts' in read && read.parts.length === 0 && read.template.yours === null;

            return 'text' in read || (isEmpty && !isHere && !hasHistory)
              ? []
              : [
                  {
                    prompt,
                    version: read.version,
                    isHere,
                    isUsed: read.isUsed,
                    safety: read.safety,
                  },
                ];
          }),
      });
    },
    sources: () => [],
  };
}
