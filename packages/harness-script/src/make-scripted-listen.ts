import type { Execute, Listen, Run, Session, TurnRecord } from '@heynixie/core';
import { match } from 'ts-pattern';

// A repeatable stand-in for a model. Each ask takes the next turn's program bodies and sends them
// through execute in order, the way a model would, and stops at the first run that is not done.
// Asking past the end of the script, or after close, is a mistake in the test and throws.
export function makeScriptedListen(turns: readonly (readonly string[])[]): Listen {
  return (execute, signal) => {
    const session = new AbortController();

    const sessionSignal = AbortSignal.any([signal, session.signal]);

    const inFlight = new Set<Promise<TurnRecord>>();

    let asked = 0;

    const opened: Session = {
      close: async () => {
        session.abort();

        await Promise.allSettled(inFlight);
      },
      ask: () => {
        const programs = turns[asked];

        asked += 1;

        if (sessionSignal.aborted) {
          return Promise.reject(new Error('the session is closed'));
        }

        if (programs === undefined) {
          return Promise.reject(new Error(`the script has no turn ${asked}`));
        }

        const turn = runPrograms(execute, programs, sessionSignal);

        inFlight.add(turn);

        return untrackTurn(turn, inFlight);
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

async function untrackTurn(
  turn: Promise<TurnRecord>,
  inFlight: Set<Promise<TurnRecord>>,
): Promise<TurnRecord> {
  try {
    return await turn;
  } finally {
    inFlight.delete(turn);
  }
}
