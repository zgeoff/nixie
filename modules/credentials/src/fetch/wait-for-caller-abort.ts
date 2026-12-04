// A promise that resolves when the caller's signal aborts, and never settles otherwise or without a
// signal.
export function waitForCallerAbort(signal: AbortSignal | null | undefined): Promise<'aborted'> {
  const aborted = Promise.withResolvers<'aborted'>();

  if (signal?.aborted === true) {
    aborted.resolve('aborted');
  } else {
    signal?.addEventListener(
      'abort',
      () => {
        aborted.resolve('aborted');
      },
      { once: true },
    );
  }

  return aborted.promise;
}
