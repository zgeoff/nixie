import { buildPasteKeys } from './build-paste-keys.ts';
import { drawScreenEvent } from './draw-screen-event.ts';
import { makeScreenReader } from './make-screen-reader.ts';
import { buildKeyMessage, startScreenInput } from './start-screen-input.ts';

export interface ViewerEvents {
  readonly send: (bytes: Uint8Array<ArrayBuffer>) => void;

  // The desktop is on the page.
  readonly onShown: () => void;

  // Somebody copied text on the desktop.
  readonly onCopy: (text: string) => void;

  // The bytes come from no desktop, so nothing more is drawn.
  readonly onBroken: () => void;
}

export interface ScreenViewer {
  readonly receive: (bytes: Uint8Array) => void;

  // Sends the keys and the pointer of the page, or stops that. nixie lets them through only for the
  // page that holds the desktop.
  readonly setInput: (isOn: boolean) => void;

  // Types the text as keys.
  readonly paste: (text: string) => void;
  readonly stop: () => void;
}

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
      for (const keysym of buildPasteKeys(text)) {
        events.send(buildKeyMessage(keysym, true));
        events.send(buildKeyMessage(keysym, false));
      }
    },
    stop: input.stop,
  };
}
