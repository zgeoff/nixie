const FENCE_LENGTH = 12;

// Fresh random hex characters on each call. Text from outside nixie sits between two of the same, so
// it can't guess them and close its block early.
export function makeFenceSource(newID: () => string): () => string {
  return () => newID().replaceAll('-', '').slice(0, FENCE_LENGTH);
}
