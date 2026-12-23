// A rebuild or a replay that stopped at one event. Carries the event ID, so the result names it.
export class ReplayError extends Error {
  override readonly name = 'ReplayError';

  readonly eventID: string;

  constructor(eventID: string, message: string, options?: ErrorOptions) {
    super(message, options);

    this.eventID = eventID;
  }
}
