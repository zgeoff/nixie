import type { OutcomeListener, OutcomeWaiters } from '../types.ts';

// Only after-commit hooks resolve a waiter, so a listener never hears an outcome that rolled back.
export function createOutcomeWaiters(): OutcomeWaiters {
  const listeners = new Map<string, Set<OutcomeListener>>();

  return {
    add: (sendID, listener) => {
      const forSend = listeners.get(sendID) ?? new Set<OutcomeListener>();

      forSend.add(listener);
      listeners.set(sendID, forSend);

      return () => {
        forSend.delete(listener);

        if (forSend.size === 0) {
          listeners.delete(sendID);
        }
      };
    },
    has: (sendID) => listeners.has(sendID),
    resolve: (sendID, outcome) => {
      for (const listener of listeners.get(sendID) ?? []) {
        listener(outcome);
      }
    },
  };
}
