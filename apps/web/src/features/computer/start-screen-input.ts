import { pickKeysym } from './pick-keysym.ts';

type SendBytes = (bytes: Uint8Array<ArrayBuffer>) => void;

export interface ScreenInput {
  readonly setOn: (isOn: boolean) => void;

  // Lifts every key that is still down, and gives what presses them again.
  readonly liftKeys: () => () => void;
  readonly stop: () => void;
}

const WHEEL_UP = 8;
const WHEEL_DOWN = 16;

// Sends the keys and the pointer that the canvas hears, while it is on.
export function startScreenInput(canvas: HTMLCanvasElement, send: SendBytes): ScreenInput {
  const state = { isOn: false, buttons: 0 };

  // The number each key was pressed with, so its release gives the same, whatever Shift does between.
  const pressed = new Map<string, number>();
  const listening = new AbortController();

  const options = { signal: listening.signal };

  const releaseKeys = (): void => {
    for (const keysym of pressed.values()) {
      send(buildKeyMessage(keysym, false));
    }

    pressed.clear();
  };

  const sendPointer = (event: MouseEvent, buttons: number): void => {
    send(buildPointerMessage(buttons, toDesktopPoint(canvas, event)));
  };

  const hearKeyDown = (event: KeyboardEvent): void => {
    // A key that repeats stays the one that was pressed.
    const keysym = pressed.get(event.code) ?? pickKeysym(event.key);

    // The paste event brings the text of this chord.
    if (!state.isOn || keysym === null || isPasteChord(event)) {
      return;
    }

    event.preventDefault();
    pressed.set(event.code, keysym);

    send(buildKeyMessage(keysym, true));
  };

  const hearKeyUp = (event: KeyboardEvent): void => {
    const keysym = pressed.get(event.code);

    if (keysym === undefined) {
      return;
    }

    event.preventDefault();
    pressed.delete(event.code);

    send(buildKeyMessage(keysym, false));
  };

  const hearPointer = (event: PointerEvent): void => {
    if (!state.isOn) {
      return;
    }

    if (event.type === 'pointerdown') {
      canvas.focus();
      canvas.setPointerCapture(event.pointerId);
    }

    state.buttons = pickButtons(event, state.buttons);

    sendPointer(event, state.buttons);
  };

  const hearWheel = (event: WheelEvent): void => {
    if (!state.isOn || event.deltaY === 0) {
      return;
    }

    const turn = event.deltaY < 0 ? WHEEL_UP : WHEEL_DOWN;

    event.preventDefault();

    sendPointer(event, state.buttons | turn);
    sendPointer(event, state.buttons);
  };

  const hearMenu = (event: MouseEvent): void => {
    if (state.isOn) {
      event.preventDefault();
    }
  };

  canvas.addEventListener('keydown', hearKeyDown, options);
  canvas.addEventListener('keyup', hearKeyUp, options);
  canvas.addEventListener('blur', releaseKeys, options);
  canvas.addEventListener('pointerdown', hearPointer, options);
  canvas.addEventListener('pointermove', hearPointer, options);
  canvas.addEventListener('pointerup', hearPointer, options);
  canvas.addEventListener('pointercancel', hearPointer, options);
  canvas.addEventListener('contextmenu', hearMenu, options);

  // Not passive, so the page itself stays where it is.
  canvas.addEventListener('wheel', hearWheel, { ...options, passive: false });

  return {
    setOn: (isOn) => {
      if (state.isOn && !isOn) {
        releaseKeys();
      }

      state.isOn = isOn;
      state.buttons = 0;
    },
    liftKeys: () => {
      const lifted = [...pressed];

      releaseKeys();

      return () => {
        for (const [code, keysym] of lifted) {
          pressed.set(code, keysym);

          send(buildKeyMessage(keysym, true));
        }
      };
    },
    stop: () => {
      listening.abort();
    },
  };
}

export function buildKeyMessage(keysym: number, isDown: boolean): Uint8Array<ArrayBuffer> {
  const message = new Uint8Array(8);
  const view = new DataView(message.buffer);

  view.setUint8(0, 4);
  view.setUint8(1, Number(isDown));
  view.setUint32(4, keysym);

  return message;
}

interface Point {
  readonly x: number;
  readonly y: number;
}

function buildPointerMessage(buttons: number, point: Point): Uint8Array<ArrayBuffer> {
  const message = new Uint8Array(6);
  const view = new DataView(message.buffer);

  view.setUint8(0, 5);
  view.setUint8(1, buttons);
  view.setUint16(2, point.x);
  view.setUint16(4, point.y);

  return message;
}

// The page shows the desktop at another size than it has.
function toDesktopPoint(canvas: HTMLCanvasElement, event: MouseEvent): Point {
  const box = canvas.getBoundingClientRect();

  return {
    x: toDesktopPlace((event.clientX - box.left) / box.width, canvas.width),
    y: toDesktopPlace((event.clientY - box.top) / box.height, canvas.height),
  };
}

function toDesktopPlace(share: number, size: number): number {
  return Math.min(Math.max(Math.floor(share * size), 0), Math.max(size - 1, 0));
}

function isPasteChord(event: KeyboardEvent): boolean {
  return (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'v';
}

// The bits of a pointer message for the buttons of a browser: left, middle, right.
const BUTTON_BITS = [1, 2, 4];

function pickButtons(event: PointerEvent, buttons: number): number {
  const bit = BUTTON_BITS[event.button] ?? 0;

  if (event.type === 'pointerdown') {
    return buttons | bit;
  }

  if (event.type === 'pointercancel') {
    return 0;
  }

  return event.type === 'pointerup' ? buttons & ~bit : buttons;
}
