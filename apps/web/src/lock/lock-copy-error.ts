// Why the tapped passkey cannot open the vault's lock private key: it holds no lock copy, it
// returned no PRF output, or its copy did not open.
export type LockCopyReason = 'no_copy' | 'no_prf' | 'bad_copy';

// A tap that cannot open the lock private key: why, and the credential of the passkey that tapped,
// so a setup that follows gives its copy to that passkey and to no other
export interface LockCopyFailure {
  readonly reason: LockCopyReason;
  readonly credentialID: string;
}

// The web client raises it before any call that opens an entry, so the server sees no such call.
export class LockCopyError extends Error implements LockCopyFailure {
  readonly reason: LockCopyReason;

  readonly credentialID: string;

  constructor(reason: LockCopyReason, credentialID: string) {
    super(`The tapped passkey cannot open the lock private key: ${reason}`);

    this.name = 'LockCopyError';
    this.reason = reason;
    this.credentialID = credentialID;
  }
}
