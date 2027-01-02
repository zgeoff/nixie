import type { DesktopPreviews, PreviewSource } from './types.ts';

export function createDesktopPreviews(): DesktopPreviews {
  const sources = new Set<PreviewSource>();
  const listeners = new Set<(source: PreviewSource | null) => void>();

  const current = () => sources.values().next().value ?? null;

  const notify = () => {
    const active = current();

    for (const listener of listeners) {
      listener(active);
    }
  };

  return {
    offer: (source) => {
      sources.add(source);

      if (sources.size === 1) {
        notify();
      }

      return () => {
        const wasCurrent = current() === source;

        if (sources.delete(source) && wasCurrent) {
          notify();
        }
      };
    },
    subscribe: (listener) => {
      listeners.add(listener);

      listener(current());

      return () => {
        listeners.delete(listener);
      };
    },
  };
}
