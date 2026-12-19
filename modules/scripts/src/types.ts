import type { JsonValue, Scope } from '@heynixie/kernel';

export interface ScriptsTables {
  scripts_scripts: {
    script_id: string;
    starter_id: string;
    event_id: string;
    started_at_ms: number;
    state: 'running' | 'waiting' | 'ended';

    // The operation it waits for, while it waits.
    waits_for: string | null;

    // 1 once the caller heard that the script waits, so its end goes there as a message.
    is_told: number;
    ended_event_id: string | null;
  };

  // What the script already heard, by the count of its action. The words stay in the action's record.
  scripts_heard: { script_id: string; count: number; operation: string; kind: string };
}

export interface ScriptsScope extends Scope {
  readonly name: 'scripts';
  readonly tables: ScriptsTables;
  readonly subjects: 'scripts.script' | 'scripts.outcome';
}

// What one action gives the script.
export type ScriptActed =
  | { readonly ok: true; readonly value: JsonValue }
  | { readonly ok: false; readonly kind: string; readonly reason: string };

export type ScriptEnd =
  | { readonly kind: 'returned'; readonly value: JsonValue }
  | { readonly kind: 'threw'; readonly message: string };

export interface ScriptPlan {
  readonly code: string;

  // The operations that the script may name.
  readonly operations: readonly string[];

  // The script's one time and its source of chance, the same each time it runs.
  readonly atMs: number;
  readonly seed: string;

  // Never settles once the script has to wait.
  readonly act: (operation: string, input: unknown) => Promise<ScriptActed>;
}

// Where a script runs. It must give the script no clock, chance, network or disk but the plan's.
export type ScriptRuntime = (plan: ScriptPlan, signal: AbortSignal) => Promise<ScriptEnd>;
