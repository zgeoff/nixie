import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { use, useEffect, useState } from 'react';
import { CatchUpContext } from '../live/catch-up-context.ts';
import { useReachFailure } from '../session/use-reach-failure.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';

const notice = css({
  color: 'text.muted',
  flexShrink: '0',
  fontSize: 'sm',
  marginInlineEnd: 'auto',
  whiteSpace: 'nowrap',
});

const quietMs = 1000;

// Says why buttons of the page stay off once that takes a moment. It stands in the bar, whose height is
// fixed, so no button of the page moves as it goes. A page that can't reach nixie says that instead.
export function CatchUpNotice(): ReactNode {
  const nixie = useNixieClient();
  const isWaiting = use(CatchUpContext).isWaiting;
  const failure = useReachFailure();
  const [isLong, setLong] = useState(false);

  // The moment counts from when the user comes back, never from when they left.
  useEffect(() => {
    const state = { stop: (): void => {} };

    const unsubscribe = nixie.page.subscribe((isShown) => {
      state.stop();

      setLong(false);

      if (isShown) {
        state.stop = nixie.startTimer(() => {
          setLong(true);
        }, quietMs);
      }
    });

    return () => {
      unsubscribe();

      state.stop();
    };
  }, [nixie]);

  return (
    <span className={notice} role="status">
      {isWaiting && isLong && failure === null ? 'Catching up…' : ''}
    </span>
  );
}
