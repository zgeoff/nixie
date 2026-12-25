import type { Clock } from '@heynixie/kernel';
import type { JoinedBrowser } from '../browser/create-browsers.ts';
import { HELD_BACK_BYTES, HOLD_BACK_MS } from '../constants.ts';

export interface SoundGate {
  readonly send: (data: string | Uint8Array) => void;
}

// Passes sound and signals on to the browser in their order, and holds them back while it hasn't taken
// what it was sent. The service sends faster than sound plays.
export function createSoundGate(
  browser: Pick<JoinedBrowser, 'socket'>,
  clock: Pick<Clock, 'sleep'>,
  over: AbortSignal,
): SoundGate {
  const held: (string | Uint8Array)[] = [];
  const state = { isPassing: false };

  const pass = async (): Promise<void> => {
    state.isPassing = true;

    while (held.length > 0 && !over.aborted) {
      if (browser.socket.readWaitingBytes() >= HELD_BACK_BYTES) {
        await clock.sleep(HOLD_BACK_MS, over);
      } else {
        const next = held.shift();

        if (next !== undefined) {
          browser.socket.send(next);
        }
      }
    }

    state.isPassing = false;
  };

  return {
    send: (data) => {
      held.push(data);

      if (!state.isPassing) {
        void pass();
      }
    },
  };
}
