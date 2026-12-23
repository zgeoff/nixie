export type PasskeyAnswer = 'added' | 'left';

// The one place where a press waits while the page adds a passkey.
export interface PasskeyDesk {
  // Opens the page that adds a passkey, and answers once one was added or you left it.
  readonly request: () => Promise<PasskeyAnswer>;
  readonly settle: (answer: PasskeyAnswer) => void;
  readonly isOpen: () => boolean;
  readonly subscribe: (onChange: () => void) => () => void;
}

export function createPasskeyDesk(): PasskeyDesk {
  const listeners = new Set<() => void>();

  const desk: { waiting: PromiseWithResolvers<PasskeyAnswer> | null } = { waiting: null };

  const tellListeners = (): void => {
    for (const listener of listeners) {
      listener();
    }
  };

  return {
    request: () => {
      desk.waiting ??= Promise.withResolvers<PasskeyAnswer>();

      tellListeners();

      return desk.waiting.promise;
    },
    settle: (answer) => {
      desk.waiting?.resolve(answer);
      desk.waiting = null;

      tellListeners();
    },
    isOpen: () => desk.waiting !== null,
    subscribe: (onChange) => {
      listeners.add(onChange);

      return () => {
        listeners.delete(onChange);
      };
    },
  };
}
