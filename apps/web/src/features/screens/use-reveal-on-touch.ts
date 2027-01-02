import { useCallback, useEffect, useRef, useState } from 'react';
import { startPlatformTimer } from '../../system/utils/start-platform-timer.ts';

const REVEAL_MS = 4000;

export interface RevealOnTouch {
  readonly isRevealed: boolean;

  // shows the buttons, for a touch that happened where this page's own listeners can't see it
  readonly reveal: () => void;
}

// Whether the screen's buttons show: false until a touch or a pointer move, then true
// for `REVEAL_MS` after the latest one.
export function useRevealOnTouch(): RevealOnTouch {
  const [isRevealed, setIsRevealed] = useState(false);
  const timer = useRef<{ stop: () => void }>({ stop: () => {} });

  const reveal = useCallback((): void => {
    timer.current.stop();

    setIsRevealed(true);

    timer.current.stop = startPlatformTimer(() => {
      setIsRevealed(false);
    }, REVEAL_MS);
  }, []);

  useEffect(() => {
    const current = timer.current;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Tab') {
        reveal();
      }
    };

    globalThis.addEventListener('keydown', handleKeyDown);
    globalThis.addEventListener('pointerdown', reveal);
    globalThis.addEventListener('pointermove', reveal);

    return () => {
      current.stop();
      globalThis.removeEventListener('keydown', handleKeyDown);
      globalThis.removeEventListener('pointerdown', reveal);
      globalThis.removeEventListener('pointermove', reveal);
    };
  }, [reveal]);

  return { isRevealed, reveal };
}
