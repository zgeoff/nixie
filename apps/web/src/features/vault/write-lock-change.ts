import type { InputOf, OutputOf } from '@heynixie/contract';
import { readDone } from '../../system/act/read-done.ts';
import { runPress } from '../../system/act/run-press.ts';
import type { PasskeyResponse } from '../../system/passkeys/types.ts';
import type { NixieClient } from '../../system/types.ts';

type LockChange = 'vault.set-up-lock' | 'vault.add-lock-copy' | 'vault.replace-recovery-copy';

// Sends one change of the lock with its tap, until nixie answers it. Throws how it ended otherwise.
export async function writeLockChange<Name extends LockChange>(
  nixie: NixieClient,
  name: Name,
  input: InputOf<Name>,
  evidence: PasskeyResponse,
): Promise<OutputOf<Name>> {
  const ended = await runPress(nixie, name, input, {
    clientActionID: crypto.randomUUID(),
    tap: { evidence },
    onRetry: () => {},
  });

  return readDone(name, ended);
}
