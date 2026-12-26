// Returns once the work settles or the signal aborts, whichever is first.
export async function waitForAbort(work: Promise<unknown>, signal?: AbortSignal): Promise<void> {
  const cut = Promise.withResolvers<void>();

  const onAbort = (): void => {
    cut.resolve();
  };

  signal?.addEventListener('abort', onAbort, { once: true });

  if (signal?.aborted === true) {
    onAbort();
  }

  await Promise.race([work, cut.promise]);

  signal?.removeEventListener('abort', onAbort);
}
