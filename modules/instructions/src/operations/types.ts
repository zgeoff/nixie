import type { Actor } from '@heynixie/kernel';
import type { InstructionsTables, createPromptVersions } from '../state/create-prompt-versions.ts';
import type { HeldPrompt, PromptRegistry, PromptWithoutSafety } from '../types.ts';

export interface InstructionsScope {
  readonly name: 'instructions';
  readonly tables: InstructionsTables;
  readonly subjects: 'instructions.prompt';
}

// What the operations work through.
export interface InstructionsParts {
  readonly registry: PromptRegistry;
  readonly versions: ReturnType<typeof createPromptVersions>;

  // The persona and each override as of the last commit, without one that would not open.
  readonly listHeld: () => readonly HeldPrompt[];
  readonly isOwner: (actor: Actor) => boolean;
  readonly onSafetyMissing: (prompts: readonly PromptWithoutSafety[]) => void;
  readonly onUnused: (prompts: readonly string[]) => void;
}
