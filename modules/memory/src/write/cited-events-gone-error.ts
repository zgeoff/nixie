// A cited event was forgotten or expired between the write's check and its commit.
export class CitedEventsGoneError extends Error {
  override readonly name = 'CitedEventsGoneError';

  readonly eventIDs: readonly number[];

  constructor(eventIDs: readonly number[]) {
    super(`the events ${eventIDs.join(', ')} can no longer be opened`);

    this.eventIDs = eventIDs;
  }
}
