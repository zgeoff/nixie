import type { SandboxRuntime } from '@heynixie/sandbox';
import type { LateRuntime, SandboxHost } from '../types.ts';

// What nixie knows of the sandbox host, from the last thing it said.
export interface HostState {
  readonly readHost: () => SandboxHost;

  // Null until the host first answers.
  readonly getRuntime: () => SandboxRuntime | null;
  readonly setRuntime: (runtime: SandboxRuntime) => void;
  readonly recordAnswer: (atMs: number) => void;
  readonly recordSilence: (reason: string) => void;

  // Aborts once the host is silent, and is aborted already while it is.
  readonly readSilence: () => AbortSignal;

  // Returns once the host answers, or the signal aborts.
  readonly waitUntilReady: (signal: AbortSignal) => Promise<void>;
}

export function createHostState(given: SandboxRuntime | LateRuntime): HostState {
  const late = 'connect' in given ? given : null;

  const state: { runtime: SandboxRuntime | null; host: SandboxHost } = {
    runtime: 'connect' in given ? null : given,
    host: { isReady: late === null, lastAnswerAtMs: null, reason: late?.reason ?? null },
  };

  const change = { silence: new AbortController(), answer: Promise.withResolvers<void>() };

  if (!state.host.isReady) {
    change.silence.abort();
  }

  return {
    readHost: () => state.host,
    getRuntime: () => state.runtime,
    setRuntime: (runtime) => {
      state.runtime = runtime;
    },
    recordAnswer: (atMs) => {
      state.host = { isReady: true, lastAnswerAtMs: atMs, reason: null };

      if (change.silence.signal.aborted) {
        change.silence = new AbortController();
      }

      change.answer.resolve();
    },
    recordSilence: (reason) => {
      if (state.host.isReady) {
        change.answer = Promise.withResolvers();
      }

      state.host = { ...state.host, isReady: false, reason };

      change.silence.abort();
    },
    readSilence: () => change.silence.signal,
    waitUntilReady: async (signal) => {
      const stopped = Promise.withResolvers<void>();

      const onAbort = (): void => {
        stopped.resolve();
      };

      signal.addEventListener('abort', onAbort, { once: true });

      while (!state.host.isReady && !signal.aborted) {
        await Promise.race([change.answer.promise, stopped.promise]);
      }

      signal.removeEventListener('abort', onAbort);
    },
  };
}
