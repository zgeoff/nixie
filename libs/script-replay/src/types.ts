import type { Guest, SandboxLimits } from '@heynixie/sandbox';
import type { FunctionPath } from './to-function-path.ts';

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

// An operation, and where a script finds it on nixie.
export interface ScriptFunction extends FunctionPath {
  readonly operation: string;
}

export interface Script {
  readonly code: string;

  // What the script finds on nixie. An operation's place never changes while its script goes on.
  readonly functions: readonly ScriptFunction[];

  // The one time that Date.now() reads.
  readonly startedAtMs: number;

  // The IANA zone of its dates.
  readonly zone: string;

  // What Math.random starts from.
  readonly seed: string;
}

// The nth call of one operation, counted in the order the script calls.
export interface CallPlace {
  readonly operation: string;
  readonly count: number;
}

export interface Want extends CallPlace {
  readonly input: JsonValue;
}

export type Answer =
  | { readonly ok: true; readonly value: JsonValue }
  | {
      readonly ok: false;
      readonly kind: string;
      readonly reason: string;

      // The operation's own refusal, for an answer of the kind refused.
      readonly refusal?: JsonValue;
    };

// A list of these is in the order the script heard them.
export interface Heard extends CallPlace {
  readonly answer: Answer;
}

export type End =
  | { readonly kind: 'returned'; readonly value: JsonValue }
  | { readonly kind: 'threw'; readonly reason: string };

export type LimitName = 'time' | 'memory' | 'result' | 'nesting';

// Wants with an end: the script finished, and never waited for these calls.
export type Next =
  | { readonly kind: 'wants'; readonly calls: readonly Want[]; readonly end: End | null }
  | { readonly kind: 'ended'; readonly end: End }

  // It waits for something that no answer brings.
  | { readonly kind: 'stuck' }

  // It no longer asks for something that it heard.
  | ({ readonly kind: 'changed-path' } & CallPlace)
  | { readonly kind: 'limit'; readonly limit: LimitName }

  // The engine or its sandbox failed, which says nothing about the script. With isSilent, nothing in the
  // sandbox answers any more.
  | { readonly kind: 'broke'; readonly isSilent?: true };

export type Replay = (
  script: Script,
  heard: readonly Heard[],
  signal: AbortSignal,
) => Promise<Next>;

export interface UsedFunction extends FunctionPath {
  // The line of its first use.
  readonly line: number;
}

// The functions of nixie that a script calls, or what is wrong with the script.
export type UsedFunctions =
  | { readonly kind: 'found'; readonly functions: readonly UsedFunction[] }
  | { readonly kind: 'refused'; readonly message: string };

// The sandbox that is open, whose ID is the same each time it opens.
export interface SandboxGuest extends Guest {
  readonly sandboxID: string;
}

// The program that replays scripts in a sandbox, and the sandbox it needs.
export interface ScriptProcess {
  // Reads a script's syntax and runs none of it, so it needs no sandbox.
  readonly readFunctions: (code: string) => Promise<UsedFunctions>;
  readonly image: string;
  readonly limits: SandboxLimits;

  // Starts the program in a sandbox that has just opened, unless it runs there already.
  readonly start: (guest: SandboxGuest) => Promise<void>;
  readonly replay: Replay;

  // Answers the program, which asks for each replay and gives back what came of it.
  readonly answer: (request: Request) => Promise<Response>;
}
