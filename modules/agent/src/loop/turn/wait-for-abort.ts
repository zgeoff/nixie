// Resolves once the signal aborts, for a race with work that may never end.
export function waitForAbort(signal: AbortSignal): Promise<void> {
  if (signal.aborted) {
    return Promise.resolve();
  }

  const aborted = Promise.withResolvers<void>();

  signal.addEventListener(
    'abort',
    () => {
      aborted.resolve();
    },
    { once: true },
  );

  return aborted.promise;
}
