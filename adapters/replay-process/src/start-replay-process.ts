import { join } from 'node:path';
import { REPLAY_LIMIT_MS } from '@heynixie/replay';
import type { Next, Replay } from '@heynixie/replay';
import type { ReplayReply, ReplayRequest } from './types.ts';

// The engine stops a script at its own limit. This is for one that the engine couldn't stop.
const KILLED_AFTER_MS = REPLAY_LIMIT_MS * 3;

export interface ReplayProcess {
  readonly replay: Replay;
  readonly stop: () => Promise<void>;
}

interface Child {
  readonly ready: Promise<void>;
  readonly exited: Promise<unknown>;
  readonly send: (request: ReplayRequest, heard: (next: Next) => void) => void;
  readonly kill: () => void;
  readonly isGone: () => boolean;
}

// Replays scripts in a process of their own, one at a time. A script that hangs or crashes the process
// ends as broke or out of time, and the next one gets a new process.
export function startReplayProcess(killedAfterMs: number = KILLED_AFTER_MS): ReplayProcess {
  const running: { child: Child | null; last: Promise<unknown> } = {
    child: null,
    last: Promise.resolve(),
  };

  const ask = async (before: Promise<unknown>, request: ReplayRequest): Promise<Next> => {
    await before;

    running.child ??= startChild();

    const next = await askChild(running.child, request, killedAfterMs);

    if (running.child.isGone()) {
      running.child = null;
    }

    return next;
  };

  return {
    replay: (script, history) => {
      const next = ask(running.last, { script, history });

      running.last = Promise.allSettled([next]);

      return next;
    },
    stop: async () => {
      const child = running.child;

      running.child = null;
      child?.kill();

      await child?.exited;
    },
  };
}

function startChild(): Child {
  const ready = Promise.withResolvers<void>();

  const state: { heard: ((next: Next) => void) | null; isKilled: boolean } = {
    heard: null,
    isKilled: false,
  };

  const child = Bun.spawn([process.execPath, join(import.meta.dir, 'run-replay-child.ts')], {
    // Nothing of nixie's environment, which may hold a secret.
    env: {},
    stdin: 'ignore',
    stdout: 'ignore',
    stderr: 'inherit',
    ipc: (reply: ReplayReply) => {
      if (reply === 'ready') {
        ready.resolve();
      } else {
        state.heard?.(reply);
      }
    },
  });

  // It keeps no nixie alive that has otherwise ended.
  child.unref();

  return {
    ready: ready.promise,
    exited: child.exited,
    send: (request, heard) => {
      state.heard = heard;

      child.send(request);
    },
    kill: () => {
      state.isKilled = true;

      child.kill('SIGKILL');
    },
    isGone: () => state.isKilled || child.exitCode !== null || child.signalCode !== null,
  };
}

async function askChild(
  child: Child,
  request: ReplayRequest,
  killedAfterMs: number,
): Promise<Next> {
  await Promise.race([child.ready, child.exited]);

  if (child.isGone()) {
    return { kind: 'broke' };
  }

  const heard = Promise.withResolvers<Next>();

  child.send(request, heard.resolve);

  const timer = setTimeout(() => {
    child.kill();
    heard.resolve({ kind: 'limit', limit: 'time' });
  }, killedAfterMs);

  const next = await Promise.race([heard.promise, child.exited]);

  clearTimeout(timer);

  return isNext(next) ? next : { kind: 'broke' };
}

// The other thing it may be is the exit code of a process that died.
function isNext(next: unknown): next is Next {
  return typeof next === 'object' && next !== null;
}
