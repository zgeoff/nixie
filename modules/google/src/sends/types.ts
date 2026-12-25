import type { CallAccount, CallContext } from '../accounts/make-account-caller.ts';
import type { GoogleOptions } from '../types.ts';
import type { AskGoogle } from '../wire/make-ask-google.ts';

export interface ServiceDeps extends Pick<GoogleOptions, 'keepSeenMs' | 'ownerName'> {
  readonly callAccount: CallAccount;
}

// What a send works with while it is out: the account it goes to, and the way to ask Google.
export interface GoogleLine extends Pick<CallContext, 'read' | 'signal'> {
  readonly accountID: string;

  // The account's address, in its one form.
  readonly address: string;
  readonly ask: AskGoogle;
}
