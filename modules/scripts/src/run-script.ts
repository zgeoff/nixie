import type { SubjectRef } from '@heynixie/kernel';
import type { Answer, Answered, Next, ScriptEnd, Want } from '@heynixie/replay';
import { ACTION_LIMIT, LIMIT_REASONS, SIDE_BY_SIDE } from './constants.ts';
import type { Became } from './types.ts';

export interface Heard {
  readonly operation: string;
  readonly count: number;
  readonly kind: string;

  // The answer itself, when only the script's own record keeps it.
  readonly answer: Answer | null;
}

export interface ScriptRun {
  readonly replay: (history: readonly Answered[]) => Promise<Next>;

  // What the script heard before it was cut off or had to wait, in order.
  readonly heard: readonly Heard[];

  // The operations whose instructions the model hasn't read, so the script stops before one.
  readonly unread: ReadonlySet<string>;

  // Acts once for each want, however often it is asked.
  readonly act: (want: Want) => Promise<Became>;

  // Keeps what the script is about to hear, before it hears it.
  readonly keepHeard: (heard: readonly Heard[]) => Promise<void>;
}

export type ScriptRunEnd =
  | ScriptEnd
  | { readonly kind: 'stopped'; readonly reason: string }
  | { readonly kind: 'waits' };

// What the script did with one operation, such as 40 reads that worked.
export interface ReportLine {
  readonly operation: string;
  readonly became: string;
  readonly times: number;
  readonly why?: string;
}

export interface ScriptRan {
  readonly end: ScriptRunEnd;
  readonly report: readonly ReportLine[];

  // What the script's words may come from.
  readonly sources: readonly SubjectRef[];

  // Whether any of them is private, so what the script returns is too.
  readonly isPrivate: boolean;
}

type Picked = { readonly answers: readonly Answered[] } | { readonly stop: string };

// Replays the script, does what it wants, and replays it with the answers, until it ends or all that it
// wants has to wait. After a crash the same loop gives it what it heard before, in the same order.
export async function runScript(run: ScriptRun): Promise<ScriptRan> {
  const history: Answered[] = [];
  const left = [...run.heard];

  const wanted = new Map<string, Want>();
  const became = new Map<string, Became>();

  const arrived: string[] = [];

  const acting = new Map<string, Promise<void>>();

  const failure: { error: unknown; is: boolean } = { error: null, is: false };

  const startActing = (key: string, want: Want): void => {
    const actOne = async (): Promise<void> => {
      try {
        const result = await run.act(want);

        became.set(key, result);

        if (result.answer !== null) {
          arrived.push(key);
        }
      } catch (error) {
        failure.error = error;
        failure.is = true;
      }

      acting.delete(key);
    };

    acting.set(key, actOne());
  };

  // The next answers to give the script: first those it heard before, then the new ones as they came.
  const pickAnswers = (): Picked => {
    const answers: Answered[] = [];

    while (left.length > 0) {
      const [next] = left;

      if (next === undefined) {
        break;
      }

      const key = toKey(next);
      const want = wanted.get(key);
      const now = became.get(key);

      if (want === undefined) {
        // Its turn may come once the script has heard those before it.
        return answers.length > 0 ? { answers } : { stop: describeChangedPath(next) };
      }

      if (now === undefined) {
        return { answers };
      }

      if (now.answer === null || now.kind !== next.kind) {
        return { stop: describeLost(next, now.kind) };
      }

      answers.push({ ...want, answer: now.answer });
      left.shift();
      arrived.splice(arrived.indexOf(key), 1);
    }

    for (const key of arrived.splice(0)) {
      const want = wanted.get(key);

      // The kernel knows this use with other input, so the script isn't where it was.
      if (want !== undefined && became.get(key)?.kind === 'diverged') {
        return { stop: describeChangedPath(want) };
      }

      const answer = became.get(key)?.answer;

      if (want !== undefined && answer !== undefined && answer !== null) {
        answers.push({ ...want, answer });
      }
    }

    return { answers };
  };

  const loop = async (): Promise<ScriptRunEnd> => {
    for (;;) {
      const next = await replayTwice(run, history);

      if (next.kind !== 'wants') {
        return { kind: 'stopped', reason: describeStop(next) };
      }

      for (const want of next.wants) {
        wanted.set(toKey(want), want);
      }

      const before = left.length;

      const unread = next.wants.find(
        (want) => run.unread.has(want.operation) && !isHeard(run.heard, want),
      );

      if (unread !== undefined) {
        return {
          kind: 'stopped',
          reason: `${unread.operation} has instructions you haven't read, so it did not run. Read its skill, then run a script for what is left`,
        };
      }

      if (wanted.size > ACTION_LIMIT) {
        return {
          kind: 'stopped',
          reason: `it asked for more than ${String(ACTION_LIMIT)} actions`,
        };
      }

      const waiting = next.wants.filter((want) => {
        const key = toKey(want);

        return !became.has(key) && !acting.has(key);
      });

      let picked = pickAnswers();

      while ('answers' in picked && picked.answers.length === 0) {
        while (waiting.length > 0 && acting.size < SIDE_BY_SIDE) {
          const want = waiting.shift();

          if (want !== undefined) {
            startActing(toKey(want), want);
          }
        }

        // Nothing is under way, so all that is left waits for someone.
        if (acting.size === 0) {
          return next.end ?? { kind: 'waits' };
        }

        await Promise.race(acting.values());

        if (failure.is) {
          throw failure.error;
        }

        picked = pickAnswers();
      }

      if ('stop' in picked) {
        return { kind: 'stopped', reason: picked.stop };
      }

      const fresh = picked.answers.slice(before - left.length);

      if (fresh.length > 0) {
        await run.keepHeard(fresh.map((answered) => toHeard(answered, became)));
      }

      history.push(...picked.answers);
    }
  };

  const end = await loop();

  // What was under way when the script stopped still happens, so the report waits for it.
  await Promise.all(acting.values());

  if (failure.is) {
    throw failure.error;
  }

  const all = [...became.values()];

  return {
    end,
    report: buildReport(wanted, became),
    sources: all.flatMap((one) => one.sources),
    isPrivate: all.some((one) => one.isPrivate),
  };
}

function toKey(want: Pick<Want, 'operation' | 'count'>): string {
  return `${want.operation}#${String(want.count)}`;
}

function describeChangedPath(at: Pick<Want, 'operation' | 'count'>): string {
  return `this script took another path than it took before, at use ${String(at.count)} of ${at.operation}, so it stops here`;
}

const FORGOTTEN =
  'something this script read or did has been forgotten or has expired since, so the script stops here';

// An answer that the script heard, and that can't be had again as it was.
function describeLost(heard: Heard, kind: string): string {
  if (kind === 'diverged') {
    return describeChangedPath(heard);
  }

  return kind === 'failed'
    ? FORGOTTEN
    : `nixie has changed since this script began, and ${heard.operation} no longer takes what the script gave it, so the script stops here`;
}

// A busy computer can make a good script late, so one late replay decides nothing.
async function replayTwice(run: ScriptRun, history: readonly Answered[]): Promise<Next> {
  const next = await run.replay(history);

  const isUnsure = next.kind === 'broke' || (next.kind === 'limit' && next.limit === 'time');

  return isUnsure ? run.replay(history) : next;
}

function describeStop(next: Exclude<Next, { kind: 'wants' }>): string {
  if (next.kind === 'stuck') {
    return 'it waits for a promise that nothing will settle. Wait only for what nixie gives you';
  }

  if (next.kind === 'changed-path') {
    return describeChangedPath(next);
  }

  return next.kind === 'limit' ? LIMIT_REASONS[next.limit] : 'nixie could not run it';
}

function isHeard(heard: readonly Heard[], want: Want): boolean {
  return heard.some((one) => one.operation === want.operation && one.count === want.count);
}

function toHeard(answered: Answered, became: ReadonlyMap<string, Became>): Heard {
  const result = became.get(toKey(answered));

  return {
    operation: answered.operation,
    count: answered.count,
    kind: result?.kind ?? '',
    answer: result?.isKept === true ? null : answered.answer,
  };
}

function buildReport(
  wanted: ReadonlyMap<string, Want>,
  became: ReadonlyMap<string, Became>,
): readonly ReportLine[] {
  const lines = new Map<string, ReportLine>();

  for (const [key, want] of wanted) {
    const result = became.get(key);
    const kind = result?.kind ?? 'never began';
    const answer = result?.answer;
    const why = answer?.ok === false ? answer.reason : undefined;
    const line = JSON.stringify([want.operation, kind, why]);

    lines.set(line, {
      operation: want.operation,
      became: kind,
      times: (lines.get(line)?.times ?? 0) + 1,
      ...(why === undefined ? {} : { why }),
    });
  }

  return [...lines.values()];
}
