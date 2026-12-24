import type { ReactNode } from 'react';
import { runRead } from '../../system/act/run-read.ts';
import type { NixieClient } from '../../system/types.ts';

// What to do next after this browser added a passkey with a code from the host, or null when you have
// no locks. Such a code never opens a lock, so the passkey has no copy of the key yet.
export async function readPasskeyNote(nixie: NixieClient): Promise<ReactNode> {
  const read = await runRead(nixie, 'vault.read-lock', {});

  return read.lock === null ? null : (
    <p>
      This passkey opens no locked secret yet. Give it a copy of the key with your recovery code on
      the page <a href="/locked-secrets">Locked secrets</a>.
    </p>
  );
}
