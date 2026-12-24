import { useState } from 'react';
import { runTappedPress } from '../act/run-tapped-press.ts';
import type { Press } from '../act/types.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';

// A button that shows one saved secret. nixie keeps no copy of its answer, so every press runs anew, and
// a locked secret takes your passkey each time. Keep the value in the state of the part that shows it
// and nowhere else.
export function useReveal(): Press<'secrets.reveal'> {
  const nixie = useNixieClient();
  const [state, setState] = useState<Press<'secrets.reveal'>['state']>('idle');
  const [openSheet, setOpenSheet] = useState<(() => void) | null>(null);

  return {
    name: 'secrets.reveal',
    state,
    openSheet,
    run: async (input) => {
      setState('sending');

      try {
        return await runTappedPress(nixie, 'secrets.reveal', input, {
          clientActionID: null,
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
