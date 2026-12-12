export class QuotedRecordForgettingError extends Error {
  override readonly name = 'QuotedRecordForgettingError';

  readonly code = 'QUOTED_RECORD_FORGETTING';

  constructor(recordSequence: number) {
    super(
      `the event ${String(recordSequence)} was removed, so it cannot be cited. Write it again without that event`,
    );
  }
}
