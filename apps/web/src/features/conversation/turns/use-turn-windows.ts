import { useState } from 'react';
import { collectHeldStretch } from './collect-held-stretch.ts';
import type { HeldStretch } from './collect-held-stretch.ts';
import { collectTurnWindows } from './collect-turn-windows.ts';
import type { TurnWindow } from './types.ts';

const nothingRead: HeldStretch = { starts: [], hasEarlier: true };

// The windows that the page reads turns for, which stay as they are when a message comes.
export function useTurnWindows(
  pageStarts: readonly number[],
  hasEarlier: boolean,
): readonly TurnWindow[] {
  const [held, setHeld] = useState(nothingRead);
  const stretch = collectHeldStretch(held, { starts: pageStarts, hasEarlier });

  if (stretch !== held) {
    setHeld(stretch);
  }

  return collectTurnWindows(stretch.starts, stretch.hasEarlier);
}
