import type { StartTimer } from '../utils/start-platform-timer.ts';

// A card counts as seen once it stays this long on screen, so a quick scroll past counts for nothing.
const SEEN_AFTER_MS = 2000;

export interface SeenWatchOptions {
  readonly startTimer: StartTimer;

  // tells nixie the card was seen; a throw leaves the watch armed for the next time the card shows
  readonly writeSeen: () => Promise<void>;
  readonly onDone: () => void;
}

export interface SeenWatch {
  readonly setOnScreen: (isOnScreen: boolean) => void;
  readonly setVisible: (isVisible: boolean) => void;
  readonly stop: () => void;
}

// Reports a card once, after it has stayed on screen for 2 seconds in a visible tab.
export function createSeenWatch(options: SeenWatchOptions): SeenWatch {
  const state: {
    isOnScreen: boolean;
    isVisible: boolean;
    isDone: boolean;
    stopTimer: (() => void) | null;
  } = { isOnScreen: false, isVisible: true, isDone: false, stopTimer: null };

  const writeReport = async (): Promise<void> => {
    state.stopTimer = null;

    try {
      await options.writeSeen();
    } catch {
      return;
    }

    state.isDone = true;

    options.onDone();
  };

  const arm = (): void => {
    state.stopTimer?.();
    state.stopTimer = null;

    if (!state.isDone && state.isOnScreen && state.isVisible) {
      state.stopTimer = options.startTimer(() => void writeReport(), SEEN_AFTER_MS);
    }
  };

  return {
    setOnScreen: (isOnScreen) => {
      state.isOnScreen = isOnScreen;

      arm();
    },
    setVisible: (isVisible) => {
      state.isVisible = isVisible;

      arm();
    },
    stop: () => {
      state.stopTimer?.();
      state.stopTimer = null;
    },
  };
}
