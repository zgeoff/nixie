// Rules takes a place whose list throws as one that may be on it. The message holds no word of the place.
export class UnreadablePlaceError extends Error {
  public override readonly name = 'UnreadablePlaceError';

  public constructor(kind: string) {
    super(`nixie can't read this ${kind}, so it can't tell whether the place is on a list`);
  }
}
