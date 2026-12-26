import { useState } from 'react';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';

export interface TranscriptSwitchState {
  readonly isOn: boolean;
  readonly setOn: (isOn: boolean) => void;
}

const storageKey = 'nixie.show-transcript';

// Whether the page shows what the model was sent. Each device keeps its own answer, and starts off.
export function useTranscriptSwitch(): TranscriptSwitchState {
  const storage = useNixieClient().storage;
  const [isOn, setIsOn] = useState(() => storage.read(storageKey) === 'on');

  return {
    isOn,
    setOn: (next) => {
      if (next) {
        storage.write(storageKey, 'on');
      } else {
        storage.remove(storageKey);
      }

      setIsOn(next);
    },
  };
}
