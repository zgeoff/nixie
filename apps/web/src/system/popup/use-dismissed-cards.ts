import { useState } from 'react';
import { parseDismissedKeys } from './parse-dismissed-keys.ts';

const STORAGE_KEY = 'nixie.dismissed-cards';

export interface DismissedCards {
  readonly keys: ReadonlySet<string>;
  readonly dismiss: (key: string) => void;
}

// The cards you dismissed in this tab. A reload keeps them, and nixie never hears of them, because each
// still waits in Approvals.
export function useDismissedCards(): DismissedCards {
  const [keys, setKeys] = useState<ReadonlySet<string>>(readKeys);

  return {
    keys,
    dismiss: (key) => {
      const next = new Set([...keys, key]);

      setKeys(next);

      try {
        globalThis.sessionStorage.setItem(STORAGE_KEY, JSON.stringify([...next]));
      } catch {
        // a browser that refuses its storage still hides the card until a reload
      }
    },
  };
}

function readKeys(): ReadonlySet<string> {
  try {
    return parseDismissedKeys(globalThis.sessionStorage.getItem(STORAGE_KEY));
  } catch {
    return new Set();
  }
}
