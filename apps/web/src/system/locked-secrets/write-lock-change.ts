import type { InputOf, OutputOf } from '@heynixie/contract';
import { readDone } from '../act/read-done.ts';
import { runPress } from '../act/run-press.ts';
import type { PasskeyResponse } from '../passkeys/types.ts';
import type { NixieClient } from '../types.ts';

type LockChange = 'secrets.set-up-lock' | 'secrets.add-lock-copy' | 'secrets.replace-recovery-copy';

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
