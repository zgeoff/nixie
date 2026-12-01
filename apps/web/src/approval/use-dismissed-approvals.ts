import { useState } from 'react';
import { z } from 'zod';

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

      globalThis.sessionStorage.setItem(storageKey, JSON.stringify([...next]));
    },
  };
}

function readDismissedIDs(): ReadonlySet<string> {
  // The server render has no storage, and shows no toast, so it reads nothing.
  const text =
    'sessionStorage' in globalThis ? globalThis.sessionStorage.getItem(storageKey) : null;

  if (text === null) {
    return new Set();
  }

  const raw: unknown = JSON.parse(text);
  const ids = z.array(z.string()).safeParse(raw);
  const dismissed = ids.success ? ids.data : [];

  return new Set(dismissed);
}
