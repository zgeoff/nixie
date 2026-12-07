// A cleanup that an erasure runs before it deletes a key throws it when the cleanup could not end.
// Its message is the sentence that tells the user to try the forget again.
export class ErasureCleanupError extends Error {
  override readonly name: string = 'ErasureCleanupError';
}
