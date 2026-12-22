import { useEffect, useEffectEvent } from 'react';
import { useNixieClient } from '../utils/use-nixie-client.ts';

const MINUTE_MS = 60_000;

// Runs onMinute once a minute while the page is open.
export function useEachMinute(onMinute: () => void): void {
  const nixie = useNixieClient();
  const runMinute = useEffectEvent(onMinute);

  useEffect(() => {
    const ticks = { stop: () => {} };

    const tick = (): void => {
      runMinute();

      ticks.stop = nixie.startTimer(tick, MINUTE_MS);
    };

    ticks.stop = nixie.startTimer(tick, MINUTE_MS);

    return () => {
      ticks.stop();
    };
  }, [nixie]);
}
