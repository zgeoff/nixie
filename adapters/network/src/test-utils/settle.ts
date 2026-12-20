// Waits for a promise to settle, so what a test asserts afterwards sees the finished call.
export async function settle(promise: Promise<unknown>): Promise<void> {
  await Promise.allSettled([promise]);
}
