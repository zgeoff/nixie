import { join } from 'node:path';
import { DEFAULT_OWNER_NAME, readDefinitions, renderPrompt } from '@heynixie/instructions';
import type { DefinitionsProblem, WiredPlaces } from '@heynixie/instructions';
import { readOptionalText } from '@zgeoff/std';

export type NixiePrompt =
  | {
      readonly kind: 'read';
      readonly system: string;

      // Files of the folder that nixie read past, such as a setting this release doesn't apply.
      readonly warnings: readonly DefinitionsProblem[];
    }
  | { readonly kind: 'refused'; readonly detail: string };

// What the standard distribution offers the model, so the prompt names only places it can reach.
const NIXIE_PLACES: WiredPlaces = {
  memory: true,
  reminders: true,
  skills: false,
  notebook: false,
  tasks: true,
};

// Renders the conversation's system prompt from the owner's definitions folder, read once at start
// as v1 read it. A folder nixie can't apply refuses with each file and why, before the model runs.
export async function readNixiePrompt(
  definitionsDir: string | undefined,
  ownerName: string | undefined,
): Promise<NixiePrompt> {
  const read = await readDefinitions((path) =>
    definitionsDir === undefined
      ? Promise.resolve(undefined)
      : readOptionalText(join(definitionsDir, path)),
  );

  if (read.kind === 'refused') {
    const detail = read.problems.map((problem) => `${problem.path}: ${problem.reason}`).join('; ');

    return { kind: 'refused', detail };
  }

  const system = renderPrompt(
    'session',
    {
      persona: read.definitions.persona,
      owner: { name: ownerName ?? DEFAULT_OWNER_NAME },
      places: NIXIE_PLACES,
    },
    read.definitions.prompts,
  );

  return { kind: 'read', system, warnings: read.definitions.warnings };
}
