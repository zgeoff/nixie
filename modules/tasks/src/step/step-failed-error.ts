import type { RecordInput } from '@heynixie/log/records';

export interface StepFailure {
  readonly reason: string;

  readonly isWaitingForOwner: boolean;

  // Fails a task that is not the conversation at this error, whatever its count of step errors.
  // The conversation never fails: a wait for the owner beside it holds the turn there.
  readonly isFinal?: true;

  // what the owner reads in place of the reason, when the failure has text for them
  readonly causeText?: string;

  readonly records: readonly RecordInput[];
}

export class StepFailedError extends Error {
  readonly reason: string;

  readonly isWaitingForOwner: boolean;

  readonly isFinal: true | undefined;

  readonly causeText: string | undefined;

  readonly records: readonly RecordInput[];

  constructor(message: string, failure: StepFailure) {
    super(message);

    this.name = 'StepFailedError';
    this.reason = failure.reason;
    this.isWaitingForOwner = failure.isWaitingForOwner;
    this.isFinal = failure.isFinal;
    this.causeText = failure.causeText;
    this.records = failure.records;
  }
}
