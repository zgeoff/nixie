import { useState } from 'react';
import { parseDismissedIDs } from './parse-dismissed-ids.ts';

const STORAGE_KEY = 'nixie.dismissed-cards';

export interface DismissedCards {
  readonly ids: ReadonlySet<string>;
  readonly dismiss: (questionID: string) => void;
}

// The cards you dismissed in this tab. A reload keeps them, and nixie never hears of them, because each
// still waits in Approvals.
export function useDismissedCards(): DismissedCards {
  const [ids, setIDs] = useState<ReadonlySet<string>>(readIDs);

  return {
    ids,
    dismiss: (questionID) => {
      const next = new Set([...ids, questionID]);

      setIDs(next);

      try {
        globalThis.sessionStorage.setItem(STORAGE_KEY, JSON.stringify([...next]));
      } catch {
        // a browser that refuses its storage still hides the card until a reload
      }
    },
  };
}

function readIDs(): ReadonlySet<string> {
  try {
    return parseDismissedIDs(globalThis.sessionStorage.getItem(STORAGE_KEY));
  } catch {
    return new Set();
  }
}
