import type { JsonObject, Scope, SubjectRef } from '@heynixie/kernel';
import type { Answer } from '@heynixie/replay';

export interface ScriptsTables {
  scripts_scripts: {
    script_id: string;
    starter_id: string;

    // The event that holds the code.
    event_id: string;
    started_at_ms: number;

    // JSON: what the script finds on nixie, and the zone of its dates, kept from its first step so it
    // finds the same when it goes on. null before that.
    operations: string | null;
    zone: string | null;
    state: 'running' | 'waiting' | 'ended';

    // 1 once the caller heard that the script waits, so its end goes there as a message.
    is_told: number;

    // The event that holds the newest report.
    outcome_event_id: string | null;
  };

  // What the script heard, in the order it heard it.
  scripts_heard: {
    script_id: string;
    position: number;
    operation: string;
    count: number;
    kind: string;

    // The event that holds the answer, when the kernel keeps no record of it.
    event_id: string | null;
  };
}

export interface ScriptsScope extends Scope {
  readonly name: 'scripts';
  readonly tables: ScriptsTables;
  readonly subjects: 'scripts.script' | 'scripts.outcome';
}

// What became of one action so far.
export interface Became {
  readonly kind: string;

  // null while nobody knows, such as before the user answers.
  readonly answer: Answer | null;

  // Whether the kernel can say it again. What it can't, the script's own record keeps.
  readonly isKept: boolean;
  readonly sources: readonly SubjectRef[];
  readonly isPrivate: boolean;
}

export type TranslatedInput =
  | { readonly kind: 'translated'; readonly value: unknown }
  | {
      readonly kind: 'invalid';
      readonly issues: readonly {
        readonly path: readonly (string | number)[];
        readonly message: string;
      }[];
    };

// Turns a model's short IDs and times into an operation's own values, and back. Whatever does it for the
// regular tools does it here.
export interface ScriptWords {
  readonly zone: () => string;
  readonly resolveInput: (
    schema: unknown,
    input: unknown,
    zone: string,
  ) => Promise<TranslatedInput>;

  // A time comes out as ISO 8601 that Date can read.
  readonly resolveOutput: (schema: unknown, value: unknown, zone: string) => Promise<unknown>;

  // A schema as the model should read it.
  readonly buildSchema: (schema: Readonly<Record<string, unknown>>, zone: string) => JsonObject;
}
