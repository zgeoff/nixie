import type { OperationName } from '@heynixie/contract';
import { useState } from 'react';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { runTappedPress } from './run-tapped-press.ts';
import type { Press } from './types.ts';

// A button whose input or answer holds a secret, so every press runs anew. Keep the value in the state
// of the part that shows it and nowhere else. makeID names a press whose answer nixie may keep, so
// asking again after a lost answer acts once.
export function useSecretPress<Name extends OperationName>(
  name: Name,
  makeID?: () => string,
): Press<Name> {
  const nixie = useNixieClient();
  const [state, setState] = useState<Press<Name>['state']>('idle');
  const [openSheet, setOpenSheet] = useState<(() => void) | null>(null);

  return {
    name,
    state,
    openSheet,
    run: async (input) => {
      setState('sending');

      try {
        return await runTappedPress(nixie, name, input, {
          clientActionID: makeID?.() ?? null,
          onWait: () => {
            setState('waiting-for-tap');
          },
          onSend: () => {
            setState('sending');
          },
          waitForPress: () =>
            new Promise((resolve) => {
              // a function in state is called, so wrap it
              setOpenSheet(() => () => {
                setOpenSheet(null);
                resolve();
              });
            }),
          onRetry: () => {
            setState('retrying');
          },
        });
      } finally {
        setState('idle');
      }
    },
  };
}
