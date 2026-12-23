// Starts the work unless the caller has stopped, and gives up the wait when the caller stops. The work
// goes on for whoever else waits for it.
export async function waitOrStop<T>(startWork: () => Promise<T>, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted();

  const stopped = Promise.withResolvers<never>();

  const stop = (): void => {
    stopped.reject(signal.reason);
  };

  signal.addEventListener('abort', stop, { once: true });

  try {
    return await Promise.race([startWork(), stopped.promise]);
  } finally {
    signal.removeEventListener('abort', stop);
  }
}
