import { PRIVATE_REASON } from './constants.ts';

// Stands in for an error whose words can quote a private line, wherever anyone may read why work
// failed. Its message says only that the reason is private.
export class PrivateReasonError extends Error {
  // The words of the error it stands in for.
  readonly privateReason: string;

  constructor(privateReason: string) {
    super(PRIVATE_REASON);

    this.name = 'PrivateReasonError';
    this.privateReason = privateReason;
  }
}
