import type { PageView } from '../types.ts';

export interface StubPage {
  readonly view: PageView;
  readonly minimize: () => void;
  readonly hide: () => void;
  readonly show: () => void;
}

// Stands in for a browser's page, on or off screen as the test says.
export function buildStubPage(isShownFirst = true): StubPage {
  const state = { isShown: isShownFirst, isSuspended: !isShownFirst };

  const suspension = new Set<(isSuspended: boolean) => void>();
  const listeners = new Set<(isShown: boolean) => void>();

  const update = (isShown: boolean): void => {
    state.isShown = isShown;

    for (const listener of listeners) {
      listener(isShown);
    }
  };

  return {
    view: {
      subscribeToSuspension: (onChange) => {
        suspension.add(onChange);

        onChange(state.isSuspended);

        return () => {
          suspension.delete(onChange);
        };
      },
      isShown: () => state.isShown,
      subscribe: (onChange) => {
        listeners.add(onChange);

        return () => {
          listeners.delete(onChange);
        };
      },
    },
    minimize: () => {
      update(false);
    },
    hide: () => {
      state.isSuspended = true;

      for (const listener of suspension) {
        listener(true);
      }

      update(false);
    },
    show: () => {
      state.isSuspended = false;

      for (const listener of suspension) {
        listener(false);
      }

      update(true);
    },
  };
}
