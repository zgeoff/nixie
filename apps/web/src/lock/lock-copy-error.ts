// Why the tapped passkey cannot open the vault's lock private key: it holds no lock copy, it
// returned no PRF output, or its copy did not open.
export type LockCopyReason = 'no_copy' | 'no_prf' | 'bad_copy';

// The web client raises it before any call that opens an entry, so the server sees no such call.
export class LockCopyError extends Error {
  readonly reason: LockCopyReason;

  constructor(reason: LockCopyReason) {
    super(`The tapped passkey cannot open the lock private key: ${reason}`);

    this.name = 'LockCopyError';
    this.reason = reason;
  }
}
