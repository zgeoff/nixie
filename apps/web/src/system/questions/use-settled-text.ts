import { useEffect, useState } from 'react';
import { useNixieClient } from '../utils/use-nixie-client.ts';

// The text as it was once it last stood still for the wait, so a reader follows your typing without
// asking nixie at each key.
export function useSettledText(text: string, waitMs: number): string {
  const nixie = useNixieClient();
  const [settled, setSettled] = useState(text);

  useEffect(() => {
    const stop = nixie.startTimer(() => {
      setSettled(text);
    }, waitMs);

    return () => {
      stop();
    };
  }, [nixie, text, waitMs]);

  return settled;
}
