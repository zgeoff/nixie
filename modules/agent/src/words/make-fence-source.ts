const FENCE_LENGTH = 12;

// Fresh random hex characters on each call, from the end of an ID, which is random in versions 4 and 7
// of a UUID. Text from outside nixie sits between two of the same, so it can't guess them and close its
// block early.
export function makeFenceSource(newID: () => string): () => string {
  return () => newID().replaceAll('-', '').slice(-FENCE_LENGTH);
}
