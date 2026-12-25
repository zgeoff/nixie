import { useEffect, useState } from 'react';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';

const SECOND_MS = 1000;

// The time, which moves on each second while the page shows it.
export function useNow(): number {
  const nixie = useNixieClient();
  const [nowMs, setNowMs] = useState(nixie.now);

  useEffect(() => {
    const ticks = { stop: () => {} };

    const tick = (): void => {
      setNowMs(nixie.now());

      ticks.stop = nixie.startTimer(tick, SECOND_MS);
    };

    ticks.stop = nixie.startTimer(tick, SECOND_MS);

    return () => {
      ticks.stop();
    };
  }, [nixie]);

  return nowMs;
}
