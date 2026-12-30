import type { Actor } from '@heynixie/kernel';
import type { ZodString } from 'zod';
import type { InstructionsTables, createPromptVersions } from '../state/create-prompt-versions.ts';
import type {
  HeldPrompt,
  InstructionsOptions,
  PromptRegistry,
  PromptWithoutSafety,
  ThreadPromptPorts,
} from '../types.ts';

export interface InstructionsScope {
  readonly name: 'instructions';
  readonly tables: InstructionsTables;
  readonly subjects: 'instructions.prompt';
}

// What the operations work through.
export interface InstructionsParts {
  readonly registry: PromptRegistry;
  readonly threads: ThreadPromptPorts | undefined;
  readonly placements: NonNullable<InstructionsOptions['placements']>;
  readonly versions: ReturnType<typeof createPromptVersions>;

  // Names a prompt in an operation's input, and says what each one is for.
  readonly promptField: ZodString;
  readonly agentIDField: ZodString;

  // The persona and each override as of the last commit, without one that would not open.
  readonly listHeld: () => readonly HeldPrompt[];
  readonly isOwner: (actor: Actor) => boolean;
  readonly onSafetyMissing: (prompts: readonly PromptWithoutSafety[]) => void;
  readonly onUnused: (prompts: readonly string[]) => void;
}
