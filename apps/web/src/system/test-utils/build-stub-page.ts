import type { PageView } from '../types.ts';

export interface StubPage {
  readonly view: PageView;
  readonly hide: () => void;
  readonly show: () => void;
}

// Stands in for a browser's page, on or off screen as the test says.
export function buildStubPage(isShownFirst = true): StubPage {
  const state = { isShown: isShownFirst };

  const listeners = new Set<(isShown: boolean) => void>();

  const update = (isShown: boolean): void => {
    state.isShown = isShown;

    for (const listener of listeners) {
      listener(isShown);
    }
  };

  return {
    view: {
      isShown: () => state.isShown,
      subscribe: (onChange) => {
        listeners.add(onChange);

        return () => {
          listeners.delete(onChange);
        };
      },
    },
    hide: () => {
      update(false);
    },
    show: () => {
      update(true);
    },
  };
}
