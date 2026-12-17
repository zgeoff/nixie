// Waits for promise to settle and returns what it rejected with. Settle a store's promise this way
// before asserting on it: under bun test, `expect(pending).rejects` can stop a worker engine's
// replies, so the test hangs.
export async function readRejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }

  throw new Error('the promise resolved, and the test expected it to reject');
}
