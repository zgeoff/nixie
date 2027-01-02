import type { ReactNode } from 'react';
import { runRead } from '../../system/act/run-read.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { NixieClient } from '../../system/types.ts';

// What to do next after this browser added a passkey with a code from the host, or null when you have
// no locks. Such a code never opens a lock, so the passkey has no copy of the key yet.
export async function readPasskeyNote(nixie: NixieClient): Promise<ReactNode> {
  const read = await runRead(nixie, 'vault.read-lock', {});

  return read.lock === null ? null : (
    <div className={pageStyles.stack}>
      <p>Use your recovery code in Vault to open locked secrets with this passkey.</p>
      <div>
        <a className={pageStyles.sectionLink} href="/vault#locked-secrets-heading">
          Open Vault
        </a>
      </div>
    </div>
  );
}
