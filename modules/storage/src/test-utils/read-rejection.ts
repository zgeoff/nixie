// Waits for promise to settle and returns what it rejected with.
export async function readRejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }

  throw new Error('the promise resolved, and the test expected it to reject');
}
