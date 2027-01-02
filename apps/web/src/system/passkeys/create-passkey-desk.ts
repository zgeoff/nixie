import type { ReactNode } from 'react';
import type { AddWithPasskey } from './types.ts';

export type PasskeyAnswer = 'added' | 'left';

// What the page that asks for a passkey knows. The code and the name are what you typed before the
// dialog opened, or null when you typed none.
export interface TypedPasskey {
  readonly code: string | null;
  readonly label: string | null;

  // Left out when you have no passkey that can allow another. The code can then not stay empty.
  readonly addWithPasskey?: AddWithPasskey;

  // what to do next with the new passkey, in the same dialog, in place of what the modules say, or null
  // for nothing
  readonly readNextStep?: (passkeyID: string, onDone: () => void) => Promise<ReactNode>;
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
      readonly end: PromiseWithResolvers<PasskeyAnswer>;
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
      desk.waiting ??= { end: Promise.withResolvers<PasskeyAnswer>(), typed };

      tellListeners();

      return desk.waiting.end.promise;
    },
    settle: (answer) => {
      desk.waiting?.end.resolve(answer);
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
