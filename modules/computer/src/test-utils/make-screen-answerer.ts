export interface FakeScreen {
  readonly width: number;
  readonly height: number;

  // The red, green and blue of every pixel.
  readonly colour: readonly [number, number, number];
}

export interface ScreenAnswerer {
  // What the screen says before the page says anything.
  readonly greeting: Uint8Array;

  // Takes one whole message of the page. Null when the screen has nothing to say to it.
  readonly answer: (message: Uint8Array) => Uint8Array | null;
}

const UPDATE_REQUEST = 3;

// Answers one page as the desktop's VNC server does: a step of the greeting for each step of the page,
// and the whole picture each time the page asks for all of it. The screen stands still, so a page that
// asks for what changed hears nothing.
export function makeScreenAnswerer(screen: FakeScreen): ScreenAnswerer {
  const steps = [new Uint8Array([1, 1]), new Uint8Array(4), buildInit(screen)];

  return {
    greeting: new TextEncoder().encode('RFB 003.008\n'),
    answer: (message) => {
      const step = steps.shift();

      if (step !== undefined) {
        return step;
      }

      const [type, isIncremental] = message;

      return type === UPDATE_REQUEST && isIncremental === 0 ? buildPicture(screen) : null;
    },
  };
}

function buildInit(screen: FakeScreen): Uint8Array {
  const init = new Uint8Array(24);
  const view = new DataView(init.buffer);

  view.setUint16(0, screen.width);
  view.setUint16(2, screen.height);

  // 32 bits a pixel, 24 of them colour, with 8 for each of red, green and blue
  init.set([32, 24, 0, 1, 0, 255, 0, 255, 0, 255, 16, 8, 0], 4);

  return init;
}

const HEADER_BYTES = 16;

function buildPicture(screen: FakeScreen): Uint8Array {
  const update = new Uint8Array(HEADER_BYTES + screen.width * screen.height * 4);
  const view = new DataView(update.buffer);

  // one rectangle of plain pixels
  view.setUint16(2, 1);
  view.setUint16(8, screen.width);
  view.setUint16(10, screen.height);

  for (let from = HEADER_BYTES; from < update.length; from += 4) {
    update.set(screen.colour, from);
  }

  return update;
}
