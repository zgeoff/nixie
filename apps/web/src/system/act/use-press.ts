import type { InputOf, OperationName } from '@heynixie/contract';
import { useState } from 'react';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { openPresses } from './open-presses.ts';
import type { OpenPress } from './open-presses.ts';
import { runPress } from './run-press.ts';
import type { Press, PressEnd } from './types.ts';

const keptMs = 120_000;

// One button that changes something. Its ID lasts until nixie answers, so a press repeated after a
// lost answer acts once, also from another screen. Another input is another press, and so is one
// made once the page showed something newer, which seen names, or 2 minutes after no answer.
export function usePress<Name extends OperationName>(name: Name, seen = ''): Press<Name> {
  const nixie = useNixieClient();
  const [state, setState] = useState<Press<Name>['state']>('idle');

  const run = async (input: InputOf<Name>): Promise<PressEnd<Name>> => {
    const open = openPresses.get(nixie) ?? new Map<string, OpenPress>();
    const key = JSON.stringify([name, seen, input]);
    const kept = open.get(key);
    const sinceEndMs = nixie.now() - (kept?.endedAtMs ?? nixie.now());
    const isKept = kept !== undefined && sinceEndMs >= 0 && sinceEndMs < keptMs;
    const clientActionID = isKept ? kept.clientActionID : crypto.randomUUID();

    openPresses.set(nixie, open);
    open.set(key, { clientActionID, endedAtMs: null });

    setState('sending');

    // nixie answered, so the next press is a new one
    const end = (): void => {
      if (open.get(key)?.clientActionID === clientActionID) {
        open.delete(key);
      }
    };

    try {
      const ended = await runPress(nixie, name, input, {
        clientActionID,
        onRetry: () => {
          setState('retrying');
        },
      });

      if (!isStillOpen(ended)) {
        end();
      } else if (open.get(key)?.clientActionID === clientActionID) {
        // another screen may have had the answer to the same press
        open.set(key, { clientActionID, endedAtMs: nixie.now() });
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
