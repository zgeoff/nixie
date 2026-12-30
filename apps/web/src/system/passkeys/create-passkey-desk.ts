export type PasskeyAnswer = 'added' | 'left';

// What you typed before the page opened. Each is null when you typed none.
export interface TypedPasskey {
  readonly code: string | null;
  readonly label: string | null;
}

const NOTHING_TYPED: TypedPasskey = { code: null, label: null };

// The one place where a press waits while the page adds a passkey.
export interface PasskeyDesk {
  // Opens the page that adds a passkey, and answers once one was added or you left it. The page goes on
  // from what you typed. An open page keeps what it has.
  readonly request: (typed?: TypedPasskey) => Promise<PasskeyAnswer>;
  readonly settle: (answer: PasskeyAnswer) => void;

  // What the open page starts from, or null while no press waits.
  readonly getAsked: () => TypedPasskey | null;
  readonly subscribe: (onChange: () => void) => () => void;
}

export function createPasskeyDesk(): PasskeyDesk {
  const listeners = new Set<() => void>();

  const desk: {
    waiting: {
      readonly end: Promise<PasskeyAnswer>;
      readonly settle: ((answer: PasskeyAnswer) => void) | undefined;
      readonly typed: TypedPasskey;
    } | null;
  } = { waiting: null };

  const tellListeners = (): void => {
    for (const listener of listeners) {
      listener();
    }
  };

  return {
    request: (typed = NOTHING_TYPED) => {
      if (desk.waiting === null) {
        let settle: ((answer: PasskeyAnswer) => void) | undefined;

        const end = new Promise<PasskeyAnswer>((resolve) => {
          settle = resolve;
        });

        desk.waiting = { typed, end, settle };
      }

      tellListeners();

      return desk.waiting.end;
    },
    settle: (answer) => {
      desk.waiting?.settle?.(answer);
      desk.waiting = null;

      tellListeners();
    },
    getAsked: () => desk.waiting?.typed ?? null,
    subscribe: (onChange) => {
      listeners.add(onChange);

      return () => {
        listeners.delete(onChange);
      };
    },
  };
}
