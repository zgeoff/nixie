import type { InputOf, OperationName } from '@heynixie/contract';
import { useRef, useState } from 'react';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { runPress } from './run-press.ts';
import type { Press, PressEnd } from './types.ts';

interface NamedPress {
  readonly clientActionID: string;

  // the input it went out with, as JSON
  readonly input: string;
}

// One button that changes something. Its ID lasts from the press until nixie answers, so a press
// repeated after a lost answer acts once. A changed input is another press, with an ID of its own.
export function usePress<Name extends OperationName>(name: Name): Press<Name> {
  const nixie = useNixieClient();
  const [state, setState] = useState<Press<Name>['state']>('idle');
  const open = useRef<NamedPress | null>(null);

  const run = async (input: InputOf<Name>): Promise<PressEnd<Name>> => {
    const text = JSON.stringify(input);

    const press =
      open.current?.input === text
        ? open.current
        : { clientActionID: crypto.randomUUID(), input: text };

    open.current = press;

    setState('sending');

    // nixie answered, so the next press is a new one
    const end = (): void => {
      if (open.current === press) {
        open.current = null;
      }
    };

    try {
      const ended = await runPress(nixie, name, input, {
        clientActionID: press.clientActionID,
        onRetry: () => {
          setState('retrying');
        },
      });

      if (!isStillOpen(ended)) {
        end();
      }

      return ended;
    } catch (error) {
      end();
      throw error;
    } finally {
      setState('idle');
    }
  };

  return { name, run, state };
}

// No answer came, or nixie stopped before the action began.
function isStillOpen(ended: PressEnd<OperationName>): boolean {
  return ended.kind === 'no-answer' || (ended.kind === 'stopped' && !ended.hasBegun);
}
