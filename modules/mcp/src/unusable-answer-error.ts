import { ServerFaultError } from './server-fault-error.ts';

// The server answered a call, so the tool may have done its work, and nixie can't use the answer.
export class UnusableAnswerError extends ServerFaultError {
  // What the tool did wrong, in words that follow its name.
  readonly fault: string;

  constructor(fault: string) {
    super(`the tool ${fault}`);

    this.name = 'UnusableAnswerError';
    this.fault = fault;
  }
}
