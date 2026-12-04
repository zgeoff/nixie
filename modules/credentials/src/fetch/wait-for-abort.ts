// A promise that rejects with `error` when the signal aborts, and never settles otherwise.
export function waitForAbort(signal: AbortSignal, error: Error): Promise<never> {
  const aborted = Promise.withResolvers<never>();

  if (signal.aborted) {
    aborted.reject(error);
  } else {
    signal.addEventListener(
      'abort',
      () => {
        aborted.reject(error);
      },
      { once: true },
    );
  }

  return aborted.promise;
}
