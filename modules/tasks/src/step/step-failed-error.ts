import type { RecordInput } from '@heynixie/log/records';

export interface StepFailure {
  readonly reason: string;

  readonly isWaitingForOwner: boolean;

  // what the owner reads in place of the reason, when the failure has text for them
  readonly causeText?: string;

  readonly records: readonly RecordInput[];
}

export class StepFailedError extends Error {
  readonly reason: string;

  readonly isWaitingForOwner: boolean;

  readonly causeText: string | undefined;

  readonly records: readonly RecordInput[];

  constructor(message: string, failure: StepFailure) {
    super(message);

    this.name = 'StepFailedError';
    this.reason = failure.reason;
    this.isWaitingForOwner = failure.isWaitingForOwner;
    this.causeText = failure.causeText;
    this.records = failure.records;
  }
}
