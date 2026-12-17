// A stored record that no write path could have left, such as a row marked erased that still holds
// its key. Carries the event ID, so a failed sync names the event.
export class DamagedRecordError extends Error {
  override readonly name = 'DamagedRecordError';

  readonly eventID: string;

  constructor(eventID: string, detail: string) {
    super(`event ${eventID} is damaged: ${detail}`);

    this.eventID = eventID;
  }
}

// Tells a damaged record from any other failure, such as a busy or closed store.
export function isDamagedRecord(error: unknown): error is DamagedRecordError {
  return error instanceof DamagedRecordError;
}
