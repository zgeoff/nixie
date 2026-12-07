// Why a setup of a passkey stopped before the web client sent it
export type LockSetupReason =
  | 'no_lock_key'

  // the first tap came from a passkey that cannot open the lock private key
  | 'holder_no_copy'
  | 'holder_no_prf'
  | 'holder_bad_copy'

  // the first tap came from the passkey to set up
  | 'same_passkey'

  // the last tap came from a passkey other than the one to set up
  | 'wrong_passkey'

  // the passkey to set up returned no PRF output
  | 'no_prf'

  // the typed text is no recovery code, or it does not open the recovery copy
  | 'bad_code'

  // the wrapped copy failed its check, so it was not sent
  | 'bad_wrap'

  // the vault gave no answer to the setup that makes its lock key pair, so the web client cannot
  // tell whether the vault stored it, and shows no code
  | 'setup_unanswered'

  // the vault gave no answer to a new recovery copy, or the read-back did not find the copy that
  // was sent, so its code is not shown
  | 'unconfirmed';

export class LockSetupError extends Error {
  readonly reason: LockSetupReason;

  constructor(reason: LockSetupReason) {
    super(`The passkey was not set up: ${reason}`);

    this.name = 'LockSetupError';
    this.reason = reason;
  }
}
