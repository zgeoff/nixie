import { useState } from 'react';
import { parseDismissedIDs } from './parse-dismissed-ids';

const storageKey = 'nixie.dismissedApprovalToasts';

export interface DismissedApprovals {
  readonly dismissedIDs: ReadonlySet<string>;
  readonly dismiss: (proposalID: string) => void;
}

// The toasts the user dismissed in this browser session. Nothing goes to the server, and the
// approvals page still lists each dismissed card.
export function useDismissedApprovals(): DismissedApprovals {
  const [dismissedIDs, setDismissedIDs] = useState<ReadonlySet<string>>(readDismissedIDs);

  return {
    dismissedIDs,
    dismiss: (proposalID) => {
      const next = new Set(dismissedIDs).add(proposalID);

      setDismissedIDs(next);

      try {
        globalThis.sessionStorage.setItem(storageKey, JSON.stringify([...next]));
      } catch {
        // A browser refuses the write when storage is full or blocked, and the toast still goes
        // for this page.
      }
    },
  };
}

function readDismissedIDs(): ReadonlySet<string> {
  // The server render has no storage, and shows no toast, so it reads nothing.
  if (!('sessionStorage' in globalThis)) {
    return new Set();
  }

  try {
    return parseDismissedIDs(globalThis.sessionStorage.getItem(storageKey));
  } catch {
    // A browser refuses the read when it blocks storage for the site.
    return new Set();
  }
}
