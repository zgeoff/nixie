import { useEffectEvent, useLayoutEffect } from 'react';

interface SettledRead {
  readonly hasLoaded: boolean;
  readonly isError: boolean;
}

// Tells the page once a read has loaded or failed, before the browser draws what it found.
export function useReadySignal(read: SettledRead, onSettled: (hasLoaded: boolean) => void): void {
  const tell = useEffectEvent(onSettled);
  const hasLoaded = read.hasLoaded;
  const isError = read.isError;

  useLayoutEffect(() => {
    if (hasLoaded || isError) {
      tell(hasLoaded);
    }
  }, [hasLoaded, isError]);
}
