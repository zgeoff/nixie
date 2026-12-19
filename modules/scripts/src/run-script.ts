import type { ActionResult, JsonValue, SubjectRef } from '@heynixie/kernel';
import { z } from 'zod';
import type { ScriptActed, ScriptEnd, ScriptRuntime } from './types.ts';

export interface Heard {
  readonly operation: string;
  readonly kind: string;
}

export interface ScriptRun {
  readonly runtime: ScriptRuntime;
  readonly code: string;
  readonly operations: readonly string[];

  // The operations whose result nixie doesn't keep, so the script couldn't hear it again.
  readonly unkept: ReadonlySet<string>;
  readonly atMs: number;
  readonly seed: string;
  readonly heard: ReadonlyMap<number, Heard>;
  readonly act: (key: string, operation: string, input: unknown) => Promise<ActionResult>;

  // Keeps what the script is about to hear, before it hears it.
  readonly keepHeard: (count: number, heard: Heard) => Promise<void>;
  readonly signal: AbortSignal;
}

export type ScriptRunEnd =
  | ScriptEnd
  | { readonly kind: 'stopped'; readonly reason: string }
  | { readonly kind: 'waits'; readonly operation: string };

export interface ScriptRan {
  readonly end: ScriptRunEnd;

  // What the script's words may come from.
  readonly sources: readonly SubjectRef[];

  // Whether any of them is private, so what the script returns is too.
  readonly isPrivate: boolean;
}

const FORGOTTEN =
  'something this script read or did has been forgotten or has expired since, so the script stops here';

const DIVERGED = 'this script took another path than it took before, so it stops here';

// Runs the script from its start. Its nth action has the key n, so an action that began before a crash
// gives what it became, and the script comes back to where it was. Actions run one at a time in the
// order the script asked for them, so a replay hears the answers in the same order too.
export async function runScript(run: ScriptRun): Promise<ScriptRan> {
  const halted = Promise.withResolvers<ScriptRunEnd>();
  const sources: SubjectRef[] = [];
  const seen = { isPrivate: false };
  const turns: { count: number; last: Promise<unknown> } = { count: 0, last: Promise.resolve() };

  const halt = (end: ScriptRunEnd): Promise<never> => {
    halted.resolve(end);

    return new Promise<never>(() => {});
  };

  const actOne = async (count: number, operation: string, input: unknown): Promise<ScriptActed> => {
    const before = run.heard.get(count);

    if (before !== undefined && before.operation !== operation) {
      return halt({ kind: 'stopped', reason: DIVERGED });
    }

    if (run.unkept.has(operation)) {
      return {
        ok: false,
        kind: 'refused',
        reason: `nixie keeps no result of ${operation}, so no script can use it`,
      };
    }

    const result = await run.act(String(count), operation, input);

    if (result.kind === 'diverged') {
      return halt({ kind: 'stopped', reason: DIVERGED });
    }

    if (isPending(result)) {
      return halt({ kind: 'waits', operation });
    }

    if (before !== undefined && before.kind !== result.kind) {
      return halt({ kind: 'stopped', reason: FORGOTTEN });
    }

    if (before === undefined) {
      await run.keepHeard(count, { operation, kind: result.kind });
    }

    sources.push(...('sources' in result ? (result.sources ?? []) : []));

    seen.isPrivate ||= 'isPrivate' in result && result.isPrivate === true;

    return toActed(result);
  };

  const takeTurn = async (
    before: Promise<unknown>,
    operation: string,
    input: unknown,
    count: number,
  ): Promise<ScriptActed> => {
    await before;

    try {
      return await actOne(count, operation, input);
    } catch (error) {
      // Whoever ended the run decided what comes next.
      halted.reject(error);

      return new Promise<never>(() => {});
    }
  };

  const runToEnd = async (): Promise<ScriptEnd> => {
    const plan = {
      code: run.code,
      operations: run.operations,
      atMs: run.atMs,
      seed: run.seed,
      act: (operation: string, input: unknown) => {
        const acted = takeTurn(turns.last, operation, input, turns.count);

        turns.count += 1;
        turns.last = acted;

        return acted;
      },
    };

    const end = await run.runtime(plan, run.signal);

    // An action that the script started and never waited for still counts.
    await turns.last;

    return end;
  };

  const end = await Promise.race([halted.promise, runToEnd()]);

  return { end, sources, isPrivate: seen.isPrivate };
}

// Nobody knows yet what came of it. A late result wakes the script's thread.
function isPending(result: ActionResult): boolean {
  return (
    result.kind === 'asked' ||
    result.kind === 'sending' ||
    (result.kind === 'sent' && result.outcome.kind === 'unknown')
  );
}

function toActed(result: ActionResult): ScriptActed {
  if (result.kind === 'done') {
    return { ok: true, value: toPlain(result.value) };
  }

  if (result.kind === 'sent' && result.outcome.kind === 'done') {
    return { ok: true, value: null };
  }

  const { kind, ...rest } = result;

  return { ok: false, kind, reason: JSON.stringify(rest) };
}

function toPlain(value: unknown): JsonValue {
  return z.json().parse(value ?? null);
}
