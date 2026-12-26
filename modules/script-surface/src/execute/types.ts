import type { SurfaceHost } from '@heynixie/agent';
import type { SubjectRef, WiredRead } from '@heynixie/kernel';
import type { ScriptProcess } from '@heynixie/script-replay';
import type { FunctionPicker } from '../functions/make-function-picker.ts';
import type { ScriptExample, ScriptOutcome } from '../types.ts';
import type { ScriptWatch } from '../watch/create-script-watch.ts';

export interface ReadScriptOutcome {
  readonly shownItems?: readonly string[];
  readonly outcome: ScriptOutcome;
  readonly sources: readonly SubjectRef[];

  // The end went, or goes, to the caller as a message.
  readonly isMessage: boolean;
}

export interface ExecuteParts {
  readonly host: SurfaceHost;

  // Null where nixie runs no script.
  readonly readFunctions: ScriptProcess['readFunctions'] | null;
  readonly pickOffered: FunctionPicker;

  // What the model can do with nixie, by the operation that does it.
  readonly abilities: Readonly<Record<string, string>>;
  readonly example: ScriptExample | null;
  readonly watch: ScriptWatch;
  readonly readOutcome: (wired: WiredRead, scriptID: string) => Promise<ReadScriptOutcome>;
  readonly clock: { readonly sleep: (durationMs: number, signal: AbortSignal) => Promise<void> };
}
