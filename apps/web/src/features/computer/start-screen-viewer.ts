import { buildPasteKeys } from './build-paste-keys.ts';
import { drawScreenEvent } from './draw-screen-event.ts';
import { makeScreenReader } from './make-screen-reader.ts';
import { buildKeyMessage, startScreenInput } from './start-screen-input.ts';
import type { ScreenViewer, ViewerEvents } from './types.ts';

// Draws the desktop's screen on the canvas, and sends what you do there while input is on.
export function startScreenViewer(canvas: HTMLCanvasElement, events: ViewerEvents): ScreenViewer {
  const reader = makeScreenReader();
  const input = startScreenInput(canvas, events.send);
  const state = { isBroken: false, isShown: false };

  const showBytes = (bytes: Uint8Array): void => {
    const read = reader.push(bytes);

    for (const event of read.events) {
      drawScreenEvent(canvas, event);

      if (event.kind === 'copied') {
        events.onCopy(event.text);
      }

      if (event.kind === 'drawn' && !state.isShown) {
        state.isShown = true;

        events.onShown();
      }
    }

    for (const reply of read.replies) {
      events.send(reply);
    }
  };

  return {
    receive: (bytes) => {
      if (state.isBroken) {
        return;
      }

      try {
        showBytes(bytes);
      } catch {
        state.isBroken = true;

        events.onBroken();
      }
    },
    setInput: input.setOn,
    paste: (text) => {
      // The Control of the paste itself is still down, and would turn each character into a shortcut.
      const pressAgain = input.liftKeys();

      for (const keysym of buildPasteKeys(text)) {
        events.send(buildKeyMessage(keysym, true));
        events.send(buildKeyMessage(keysym, false));
      }

      pressAgain();
    },
    stop: input.stop,
  };
}
