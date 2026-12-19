// Never answers, and fails once its signal aborts, as a slow call does that nixie calls off.
export function waitForAbort(signal: AbortSignal): Promise<never> {
  return new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => {
      reject(new Error('called off'));
    });
  });
}
