import type { ModelWords, ReadTriggers } from '@heynixie/agent';
import type { Clock, Log, Scope, SubjectRef, WiredRead } from '@heynixie/kernel';
import type { Answer, JsonValue, ScriptProcess } from '@heynixie/script-replay';

export interface ScriptsTables {
  scripts_scripts: {
    script_id: string;

    // The action that started it.
    action_id: string;
    starter_id: string;

    // The cause of the action that started it, as JSON.
    cause: string;
    started_at_ms: number;
    started_event_id: string;

    // Null until its first step fixes them.
    zone: string | null;
    functions: string | null;
    seed: string | null;
    state: 'open' | EndState;

    // 1 when the turn that started it heard its end.
    is_told: number;

    // Null until it ends.
    outcome_id: string | null;
    reported_event_id: string | null;
  };
  scripts_heard: {
    script_id: string;
    place: number;
    operation: string;
    count: number;

    // done, sent, or the kind of the error that the program got.
    kind: string;
    action_id: string | null;
    event_id: string;

    // The subjects that the answer copies words from, as JSON.
    sources: string;
  };
}

export interface ScriptsScope extends Scope {
  readonly name: 'scripts';
  readonly tables: ScriptsTables;
  readonly subjects: 'scripts.script' | 'scripts.outcome';
}

type EndState = 'returned' | 'threw' | 'stopped';

export interface OutcomeAction {
  readonly operation: string;
  readonly became: string;
  readonly times: number;
  readonly why?: string;
}

export interface ShownPicture {
  readonly fileID: string;
}

export interface ScriptOutcome {
  readonly state: 'running' | 'waits' | EndState;
  readonly result?: unknown;
  readonly why?: string;
  readonly actions: readonly OutcomeAction[];
  readonly pictures: readonly ShownPicture[];
}

// How a script ended.
export type ScriptEnd =
  | { readonly state: 'returned'; readonly result: JsonValue }
  | {
      readonly state: 'threw' | 'stopped';
      readonly why: string;

      // Nobody knows how far a call got, so the caller hears to check, once any call began.
      readonly isUnsure?: true;
    };

// One answer that a script heard, or is about to hear.
export interface HeardCall {
  readonly operation: string;
  readonly count: number;
  readonly kind: string;
  readonly answer: Answer;

  // What the user changed on the card before they approved the call.
  readonly changed?: string;

  // Null for an answer that no action gave.
  readonly actionID: string | null;
  readonly sources: readonly SubjectRef[];

  // The picture that it asked nixie to show the model.
  readonly picture?: ShownPicture;
}

export interface ScriptExample {
  // The operation behind the function that the code calls.
  readonly operation: string;
  readonly code: string;
}

export interface CreateExecuteSurfaceOptions {
  readonly listShownItems?: (
    operation: string,
    answer: unknown,
    returned: unknown,
  ) => readonly string[];

  // Where scripts replay. null refuses every script.
  readonly process: ScriptProcess | null;

  // How IDs, times and files reach a script, the same value that the agent has.
  readonly words: ModelWords;

  // What the texts that a model reads call the user.
  readonly ownerName: string;
  readonly readZone: (wired: WiredRead) => Promise<string>;
  readonly clock: Pick<Clock, 'now' | 'sleep'>;

  // The operations that only a context source runs, so no script has them.
  readonly listHiddenOperations: () => readonly string[];

  // What the model can do with nixie, by the operation that does it, each as a phrase that follows "You
  // can". The description of execute says those that the thread's scripts can call, in this order, such
  // as { 'garden.water': 'water the beds' }.
  readonly abilities?: Readonly<Record<string, string>>;

  // The description of execute shows it to a thread whose scripts can call its operation.
  readonly example?: ScriptExample;

  // Fills each trigger field of what a script calls. Left out, a trigger field takes any trigger by
  // name.
  readonly triggers?: ReadTriggers;

  // Hears of two operations that a script would find under one name.
  readonly log: Log;
}
