import type { InstructionGate, SurfaceHost } from '@heynixie/agent';
import type { SubjectRef, WiredRead } from '@heynixie/kernel';
import type { ScriptProcess } from '@heynixie/script-replay';
import type { ScriptOutcome } from '../types.ts';
import type { ScriptWatch } from '../watch/create-script-watch.ts';

export interface AddToOptions {
  // What the agent gives the regular tools.
  readonly host: SurfaceHost;

  // Left out, no operation has instructions to read first.
  readonly gate?: InstructionGate;

  // The model gets execute, and no other tool.
  readonly isAlone?: true;
}

export interface ReadScriptOutcome {
  readonly outcome: ScriptOutcome;
  readonly sources: readonly SubjectRef[];
  readonly isPrivate: boolean;

  // The end went, or goes, to the caller as a message.
  readonly isMessage: boolean;
}

export interface ExecuteParts extends AddToOptions {
  // Null where nixie runs no script.
  readonly readFunctions: ScriptProcess['readFunctions'] | null;

  // The user's configured name.
  readonly ownerName: string;
  readonly listHiddenOperations: () => readonly string[];
  readonly watch: ScriptWatch;
  readonly readOutcome: (wired: WiredRead, scriptID: string) => Promise<ReadScriptOutcome>;
  readonly clock: { readonly sleep: (durationMs: number, signal: AbortSignal) => Promise<void> };
}
