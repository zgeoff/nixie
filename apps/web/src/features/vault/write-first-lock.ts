import { runRead } from '../../system/act/run-read.ts';
import type { NixieClient } from '../../system/types.ts';
import { LockStepError } from './lock-step-error.ts';
import type { ConfirmedCode, WaitForPress } from './types.ts';
import { writeLockSetUp } from './write-lock-set-up.ts';

// Sets up your locks with the passkey you added last, once you have one, and returns the recovery code
// to show.
export async function writeFirstLock(
  nixie: NixieClient,
  waitForPress: WaitForPress,
): Promise<ConfirmedCode> {
  let passkeyID = await readNewestPasskey(nixie);

  if (passkeyID === null) {
    await nixie.passkeys.request();

    passkeyID = await readNewestPasskey(nixie);
  }

  if (passkeyID === null) {
    throw new LockStepError('This takes a passkey, so nothing changed. Add one first.');
  }

  return writeLockSetUp(nixie, passkeyID, waitForPress);
}

async function readNewestPasskey(nixie: NixieClient): Promise<string | null> {
  const listed = await runRead(nixie, 'devices.list-passkeys', {});

  return listed.findLast((passkey) => passkey.endedAtMs === null)?.passkeyID ?? null;
}
