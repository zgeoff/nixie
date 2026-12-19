// One thing the script asked for: the nth use of one operation. The input is the JSON the script gave.
export interface Want {
  readonly operation: string;
  readonly count: number;
  readonly input: string;
}

export type Answer =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly kind: string; readonly reason: string };

// A want with what came of it. A history lists them in the order the script hears them.
export interface Answered extends Want {
  readonly answer: Answer;
}

export interface Script {
  readonly code: string;

  // The operations the script finds on nixie, as <area>.<action>.
  readonly operations: readonly string[];

  // The one time the script reads, which also seeds its random numbers.
  readonly atMs: number;

  // The IANA zone of its dates.
  readonly zone: string;
}

export type ScriptEnd =
  | { readonly kind: 'returned'; readonly value: unknown }
  | { readonly kind: 'threw'; readonly message: string };

export type LimitName = 'time' | 'memory' | 'result';

// A script that has ended may have wants it never waited for. A stuck one waits for a promise that no
// answer settles. After a changed path, the history holds an answer that the script never asked for.
export type Next =
  | {
      readonly kind: 'wants';
      readonly wants: readonly Want[];
      readonly end: ScriptEnd | null;
    }
  | { readonly kind: 'stuck' }
  | { readonly kind: 'changed-path'; readonly operation: string; readonly count: number }
  | { readonly kind: 'limit'; readonly limit: LimitName }
  | { readonly kind: 'broke' };

export type Replay = (script: Script, history: readonly Answered[]) => Promise<Next>;
