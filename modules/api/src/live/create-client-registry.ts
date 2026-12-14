import type { Clock } from '@heynixie/clock';

export interface Presence {
  // true while any session's newest sessions.shown lies within withinMs
  readonly isPresent: (withinMs: number) => boolean;
}

export interface ClientRegistry {
  // read by the push notifier
  readonly presence: Presence;

  // notes that a session shows nixie on screen now
  readonly recordShown: (sessionID: string) => void;
  readonly locks: Map<string, Set<(deadlineMs: number | null) => void>>;
  readonly updateLock: (sessionID: string, deadlineMs: number | null) => void;
}

export interface ClientRegistryOptions {
  readonly clock: Clock;
}

// In memory: a restart forgets it, and each client calls and opens again. An open stream never
// counts as presence, and only a sessions.shown beat does.
export function createClientRegistry(options: ClientRegistryOptions): ClientRegistry {
  const shownAtMs = new Map<string, number>();
  const locks: ClientRegistry['locks'] = new Map();

  return {
    locks,
    updateLock: (sessionID, deadlineMs) => {
      if (deadlineMs !== null && deadlineMs <= options.clock.now()) {
        shownAtMs.delete(sessionID);
      }

      for (const listener of locks.get(sessionID) ?? []) {
        listener(deadlineMs);
      }
    },
    presence: {
      isPresent: (withinMs) =>
        shownAtMs.values().some((atMs) => options.clock.now() - atMs <= withinMs),
    },
    recordShown: (sessionID) => {
      shownAtMs.set(sessionID, options.clock.now());
    },
  };
}
