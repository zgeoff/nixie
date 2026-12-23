import type { BrowserLock, LockState } from '../lock/types.ts';

export interface StubLock {
  readonly lock: BrowserLock;

  // Shows this state from now on, as nixie or another tab would bring about.
  readonly update: (state: LockState) => void;

  // How often the page pressed the lock, and how often it asked how the lock stands,
  // with or without a cover.
  readonly counts: { readonly presses: number; readonly checks: number };
}

// Stands in for the lock of a browser, open until the test says otherwise.
export function buildStubLock(): StubLock {
  const shown: { state: LockState } = { state: { kind: 'open', refusal: null } };
  const counts = { presses: 0, checks: 0 };

  const listeners = new Set<() => void>();

  const update = (state: LockState): void => {
    shown.state = state;

    for (const listener of listeners) {
      listener();
    }
  };

  return {
    lock: {
      readState: () => shown.state,
      subscribe: (onChange) => {
        listeners.add(onChange);

        return () => {
          listeners.delete(onChange);
        };
      },
      start: () => () => {},
      begin: () => {},
      end: () => {},
      press: () => {
        counts.presses += 1;
      },
      dismissRefusal: () => {
        update({ kind: 'open', refusal: null });
      },
      check: () => {
        counts.checks += 1;
      },
      cover: () => {
        counts.checks += 1;
      },
      settle: () => {},
      readLockNumber: () => 1,
      readSessionID: () => 'session-1',
    },
    update,
    counts,
  };
}
