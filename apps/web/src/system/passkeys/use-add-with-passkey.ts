import { useEffect, useRef, useState } from 'react';
import { describeRequestError } from '../errors/describe-request-error.ts';
import type { AddWithPasskey, AddWithPasskeyEnd, PressChoice } from './types.ts';

export interface PasskeyApproval {
  readonly isPending: boolean;

  // answers the press that the browser wants before it opens a sheet, or null while it wants none
  readonly answer: ((choice: PressChoice) => void) | null;

  // what went wrong, or null
  readonly message: string | null;
  readonly run: (add: AddWithPasskey, label: string) => Promise<AddWithPasskeyEnd['kind']>;
}

// Adds a passkey that one you have allows.
export function useAddWithPasskey(): PasskeyApproval {
  const [isPending, setPending] = useState(false);
  const [answer, setAnswer] = useState<((choice: PressChoice) => void) | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const isOpen = useRef(false);
  const waiting = useRef<PromiseWithResolvers<PressChoice> | null>(null);

  // An add that waits as the page goes ends, so it overwrites any key it holds.
  useEffect(() => {
    isOpen.current = true;

    return () => {
      isOpen.current = false;
      waiting.current?.resolve('cancel');
    };
  }, []);

  const waitForPress = (): Promise<PressChoice> => {
    if (!isOpen.current) {
      return Promise.resolve('cancel');
    }

    const press = Promise.withResolvers<PressChoice>();

    waiting.current = press;

    setAnswer(() => (choice: PressChoice) => {
      setAnswer(null);

      press.resolve(choice);
    });

    return press.promise;
  };

  return {
    isPending,
    answer,
    message,
    run: async (add, label) => {
      setPending(true);
      setMessage(null);

      try {
        const given = label === '' ? null : label;

        const end = await add(given, waitForPress);

        if (end.kind === 'not-added') {
          setMessage(end.sentence);
        }

        return end.kind;
      } catch (error) {
        setMessage(describeRequestError(error));

        return 'not-added';
      } finally {
        setPending(false);
      }
    },
  };
}
