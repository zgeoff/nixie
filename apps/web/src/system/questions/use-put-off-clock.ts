import { useEffect, useState } from 'react';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { isPutOff } from './is-put-off.ts';
import type { Question } from './types.ts';

// A browser timer can't wait longer than 24.8 days, and it stands still while the device sleeps.
const MOST_WAIT_MS = 60_000;

// The time to compare each question's return with. It moves on by itself as the next one returns, so
// an open page shows that question as waiting with no new read.
export function usePutOffClock(questions: readonly Question[]): number {
  const nixie = useNixieClient();
  const [nowMs, setNowMs] = useState(() => nixie.now());

  const nextMs = questions
    .filter((question) => isPutOff(question, nowMs))
    .reduce(
      (earliest, question) => Math.min(earliest, question.laterUntilMs ?? earliest),
      Infinity,
    );

  useEffect(() => {
    if (nextMs === Infinity) {
      return () => {};
    }

    const timer = { stop: () => {} };

    const startWait = (): void => {
      const waitMs = Math.min(Math.max(nextMs - nixie.now(), 0), MOST_WAIT_MS);

      timer.stop = nixie.startTimer(() => {
        if (nixie.now() < nextMs) {
          startWait();
        } else {
          setNowMs(nixie.now());
        }
      }, waitMs);
    };

    startWait();

    return () => {
      timer.stop();
    };
  }, [nixie, nextMs]);

  return nowMs;
}
