// A phone that slept can hold a dead connection that no error reports, so a page that becomes
// visible again, or a browser that comes back online, counts as a wake.
export function subscribeToBrowserWake(onWake: () => void): () => void {
  const onChange = (): void => {
    if (globalThis.document.visibilityState === 'visible') {
      onWake();
    }
  };

  globalThis.addEventListener('online', onChange);
  globalThis.document.addEventListener('visibilitychange', onChange);

  return () => {
    globalThis.removeEventListener('online', onChange);
    globalThis.document.removeEventListener('visibilitychange', onChange);
  };
}
