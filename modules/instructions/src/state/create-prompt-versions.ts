import type { VersionsTables } from '@heynixie/versions';
import { versioned } from '@heynixie/versions';
import { promptBodySchema } from '../schema/prompt-body-schema.ts';

export type InstructionsTables = VersionsTables<'instructions', 'prompt'>;

// The persona and each prompt override as one versioned item each. Nothing is undone; the owner
// changes one again.
export function createPromptVersions() {
  return versioned<InstructionsTables>()({
    owner: 'instructions',
    type: 'prompt',
    body: promptBodySchema,
    undo: false,
  });
}
