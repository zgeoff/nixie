import type { Execute, Run } from '@heynixie/core';
import { match } from 'ts-pattern';
import type { Listen, Session, TurnRecord } from './types.ts';

// A repeatable stand-in for a model. Each ask takes the next turn's program bodies and sends them
// through execute in order, the way a model would, and stops at the first run that is not done.
// Asking past the end of the script, or after close, is a mistake in the test and throws.
export function makeScriptedListen(turns: readonly (readonly string[])[]): Listen {
  return (execute, signal) => {
    const session = new AbortController();

    const sessionSignal = AbortSignal.any([signal, session.signal]);
    let asked = 0;

    const opened: Session = {
      close: () => {
        session.abort();
      },
      ask: () => {
        const programs = turns[asked];

        asked += 1;

        if (programs === undefined) {
          return Promise.reject(new Error(`the script has no turn ${asked}`));
        }

        return runPrograms(execute, programs, sessionSignal);
      },
    };

    return Promise.resolve(opened);
  };
}

export const SCRIPTED_MODEL = 'scripted';

async function runPrograms(
  execute: Execute,
  programs: readonly string[],
  signal: AbortSignal,
): Promise<TurnRecord> {
  const calls: TurnRecord['calls'] = [];

  for (const code of programs) {
    signal.throwIfAborted();

    const run = await execute({ code }, signal);

    calls.push({ code, run });

    if (run.kind !== 'done') {
      break;
    }
  }

  const last = calls.at(-1);
  const reply = last === undefined ? '' : formatReply(last.run);

  return { model: SCRIPTED_MODEL, tools: ['execute'], calls, reply };
}

function formatReply(run: Run): string {
  return match(run)
    .with({ kind: 'done' }, (done) => `done: ${JSON.stringify(done.result)}`)
    .with({ kind: 'held' }, (held) => `waiting for approval of ${held.pending.operation}`)
    .with({ kind: 'stopped' }, (stopped) => `stopped: ${stopped.reason}`)
    .exhaustive();
}
