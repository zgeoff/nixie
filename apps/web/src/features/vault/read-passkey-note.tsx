import type { ReactNode } from 'react';
import { runRead } from '../../system/act/run-read.ts';
import type { NixieClient } from '../../system/types.ts';
import { PasskeyAccess } from './passkey-access.tsx';

// What to do next after this browser added a passkey, or null when it opens your locks already or you
// have none.
export async function readPasskeyNote(nixie: NixieClient): Promise<ReactNode> {
  const [read, listed] = await Promise.all([
    runRead(nixie, 'vault.read-lock', {}),
    runRead(nixie, 'devices.list-passkeys', {}),
  ]);

  const view = read.lock;
  const added = listed.findLast((passkey) => passkey.endedAtMs === null);

  if (
    view === null ||
    added === undefined ||
    view.copies.some((copy) => copy.passkeyID === added.passkeyID)
  ) {
    return null;
  }

  return (
    <PasskeyAccess
      passkey={{ passkeyID: added.passkeyID, name: added.label ?? 'The new passkey' }}
      view={view}
    />
  );
}
