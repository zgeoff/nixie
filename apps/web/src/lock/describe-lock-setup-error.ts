import { describeVaultError } from '../vault/describe-vault-error';
import type { LockSetupReason } from './lock-setup-error';
import { LockSetupError } from './lock-setup-error';

const words: Readonly<Record<LockSetupReason, string>> = {
  no_lock_key: 'The vault has no lock key yet, so there is nothing to set this passkey up with.',
  holder_no_copy:
    'The first passkey you tapped holds no copy of the vault lock key. Start again, and tap one that does first.',
  holder_no_prf:
    'The first passkey you tapped returned no PRF output, so it could not open its copy. Start again with another passkey that holds a copy.',
  holder_bad_copy:
    'The copy on the first passkey you tapped did not open. Start again with another passkey that holds a copy, or use the recovery code.',
  same_passkey:
    'The first tap came from the passkey you are setting up. Start again: tap a passkey that holds a copy first, then the passkey to set up.',
  wrong_passkey:
    'The last tap came from a different passkey than the one you are setting up, so nothing was saved. Start again, and finish with the passkey that could not open the entry.',
  no_prf:
    'The passkey to set up returned no PRF output, so it can never open a locked entry. Use another passkey.',
  bad_code:
    'That recovery code did not open the vault lock key. Check each letter and digit, and try again.',
  bad_wrap: 'The copy for this passkey failed its check, so it was not saved. Try again.',
  setup_unanswered:
    'The vault did not answer, so this page cannot tell whether it kept the new lock key, and it shows you no recovery code. Click Lock again. If the entry then locks and no recovery code shows, make a new one on the Passkeys page.',
  unconfirmed:
    'This page could not confirm that the vault kept the recovery code it made, so it shows you none. Make a new recovery code on the Passkeys page.',
};

// What to do after a setup of a passkey that did not finish. Nothing changed in each case but the
// last 2, where the vault may hold a recovery copy whose code nobody saw.
export function describeLockSetupError(error: unknown): string {
  return error instanceof LockSetupError ? words[error.reason] : describeVaultError(error);
}
