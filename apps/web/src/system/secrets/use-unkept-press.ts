import type { OperationName } from '@heynixie/contract';
import { useState } from 'react';
import { runTappedPress } from '../act/run-tapped-press.ts';
import type { Press } from '../act/types.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';

// A button whose input or answer holds a secret, so the page keeps neither once nixie answers. Every
// press runs anew, also after a lost answer. makeID names the press for nixie, which then gives its
// answer again when the page asks again, or null for one whose answer nixie may not keep.
export function useUnkeptPress<Name extends OperationName>(
  name: Name,
  makeID: () => string | null,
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
          clientActionID: makeID(),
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
