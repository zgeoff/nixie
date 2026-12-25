import { SendRefusedError } from '@heynixie/kernel';

// Google ended the sign-in of the account, so only a new one helps.
export class SignInEndedError extends SendRefusedError {
  constructor() {
    super('Google ended the sign-in of this account.');

    this.name = 'SignInEndedError';
  }
}
