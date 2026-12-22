// A browser that comes back online can hold a dead connection that no error reports.
export function subscribeToBrowserWake(onWake: () => void): () => void {
  globalThis.addEventListener('online', onWake);

  return () => {
    globalThis.removeEventListener('online', onWake);
  };
}
