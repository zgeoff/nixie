import { useEffectEvent, useLayoutEffect } from 'react';

// Tells the page once a read has answered or failed, before the browser draws what it found.
export function useReadySignal(isPending: boolean, onReady: () => void): void {
  const tell = useEffectEvent(onReady);

  useLayoutEffect(() => {
    if (!isPending) {
      tell();
    }
  }, [isPending]);
}
