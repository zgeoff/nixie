import type { ContractClient, ContractInputs, PRFUnlock } from '@heynixie/contract';
import { LockCopyError } from '../lock/lock-copy-error';
import { openEntryKey } from '../lock/open-entry-key';
import { openPasskeyCopy } from '../lock/open-passkey-copy';
import { startAssertion } from './start-assertion';

type ChallengeFor = ContractInputs['passkeys']['challenge']['for'];

type Assertion = NonNullable<ContractInputs['approvals']['answerProposal']['passkey']>;

export interface LockedTap {
  readonly passkey: Assertion;

  // The PRF output of the same assertion on an entry's own salt, for an entry locked for its own
  // passkeys. Absent when the passkey returned none, and for an entry sealed to the lock public key.
  readonly prf?: PRFUnlock;

  // The entry key that the tap opened, for an entry sealed to the lock public key. The caller sends
  // it with the request and keeps no copy: it lives in this one object.
  readonly entryKey?: string;
}

// Asks the passkey for an assertion on a locked-entry check, from one tap. For an entry sealed to
// the lock public key, the tap's PRF output opens the passkey's lock copy and then the entry key,
// and the output never leaves this call. It throws before any call when the passkey cannot open it.
export async function askLockedPasskey(
  client: ContractClient,
  binding: ChallengeFor,
): Promise<LockedTap> {
  const started = await startAssertion(client, binding);

  const lock = started.lock;

  // only a check that opens an entry opens its key, whatever the challenge carries
  if (lock?.entryKey === undefined || !isOpeningCheck(binding)) {
    // a PRF output on the vault salt opens the lock private key, so it goes to no server
    return {
      passkey: started.assertion,
      ...(started.prfOutput === undefined || lock !== undefined
        ? {}
        : { prf: { credentialID: started.assertion.id, output: started.prfOutput } }),
    };
  }

  const privateKey = await openPasskeyCopy(lock, {
    credentialID: started.assertion.id,
    prfOutput: started.prfOutput,
    salt: started.prfSalt,
  });

  try {
    const entryKey = await openEntryKey(lock.entryKey, privateKey);

    if (entryKey === null) {
      throw new LockCopyError('bad_copy', started.assertion.id);
    }

    return { passkey: started.assertion, entryKey };
  } finally {
    privateKey.fill(0);
  }
}

const openingOps: ReadonlySet<string> = new Set(['reveal', 'unlock', 'update', 'answer', 'resume']);

// Whether the check is for a call that takes an entry key. A lock and a passkey added to one entry
// take none, so no entry key is opened for them and none can ride on their request.
function isOpeningCheck(binding: ChallengeFor): boolean {
  return binding.kind === 'locked_answer' && openingOps.has(binding.op);
}
