interface Area {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

// What the desktop's screen says, once its bytes are read.
export type ScreenEvent =
  | { readonly kind: 'size'; readonly width: number; readonly height: number }

  // pixels of 4 bytes each: red, green, blue and one that says nothing
  | ({ readonly kind: 'pixels'; readonly pixels: Uint8Array } & Area)

  // a part of the screen that moved
  | ({ readonly kind: 'copy'; readonly fromX: number; readonly fromY: number } & Area)

  // everything of one update is drawn
  | { readonly kind: 'drawn' }

  // somebody copied text on the desktop
  | { readonly kind: 'copied'; readonly text: string };

interface ScreenRead {
  readonly events: readonly ScreenEvent[];

  // the bytes to send back, in order
  readonly replies: readonly Uint8Array<ArrayBuffer>[];
}

interface ScreenReader {
  // Throws on bytes that no desktop sends.
  readonly push: (bytes: Uint8Array) => ScreenRead;
}

interface ReaderState {
  phase: 'version' | 'security' | 'result' | 'init' | 'messages';
  buffer: Uint8Array;
  width: number;
  height: number;

  // the rectangles of the update under way that are still to come
  rectangles: number;
}

// Reads the bytes of a VNC screen, whatever size they arrive in, and answers its handshake. It asks for
// plain pixels, so it needs no decoder. RFC 6143 lays the messages out.
export function makeScreenReader(): ScreenReader {
  const state: ReaderState = {
    phase: 'version',
    buffer: new Uint8Array(),
    width: 0,
    height: 0,
    rectangles: 0,
  };

  return {
    push: (bytes) => {
      state.buffer = joinBytes(state.buffer, bytes);

      const events: ScreenEvent[] = [];
      const replies: Uint8Array<ArrayBuffer>[] = [];

      for (;;) {
        const read = takeNext(state);

        if (read === null) {
          return { events, replies };
        }

        events.push(...read.events);
        replies.push(...read.replies);
      }
    },
  };
}

function joinBytes(first: Uint8Array, second: Uint8Array): Uint8Array {
  const joined = new Uint8Array(first.byteLength + second.byteLength);

  joined.set(first);
  joined.set(second, first.byteLength);

  return joined;
}

const VERSION = new TextEncoder().encode('RFB 003.008\n');

const NO_SECURITY = 1;

// Null when the buffer holds no whole message yet.
function takeNext(state: ReaderState): ScreenRead | null {
  if (state.phase === 'version') {
    const version = takeBytes(state, VERSION.byteLength);

    if (version === null) {
      return null;
    }

    state.phase = 'security';

    return { events: [], replies: [VERSION] };
  }

  if (state.phase === 'security') {
    const [kinds] = state.buffer;
    const listed = kinds === undefined ? null : takeBytes(state, 1 + kinds);

    if (listed === null) {
      return null;
    }

    if (!listed.subarray(1).includes(NO_SECURITY)) {
      throw new Error('the screen asks for a password');
    }

    state.phase = 'result';

    return { events: [], replies: [new Uint8Array([NO_SECURITY])] };
  }

  if (state.phase === 'result') {
    const result = takeBytes(state, 4);

    if (result === null) {
      return null;
    }

    if (result.some((byte) => byte !== 0)) {
      throw new Error('the screen let nobody in');
    }

    state.phase = 'init';

    // shares the screen with whoever else watches
    return { events: [], replies: [new Uint8Array([1])] };
  }

  return state.phase === 'init' ? takeInit(state) : takeMessage(state);
}

function takeBytes(state: ReaderState, size: number): Uint8Array | null {
  if (state.buffer.byteLength < size) {
    return null;
  }

  const taken = state.buffer.subarray(0, size);

  state.buffer = state.buffer.subarray(size);

  return taken;
}

const INIT_BYTES = 24;

// 32 bits a pixel with red first, which a canvas takes as it is.
const PIXEL_FORMAT = [32, 24, 0, 1, 0, 255, 0, 255, 0, 255, 0, 8, 16, 0, 0, 0];

const SET_PIXEL_FORMAT = new Uint8Array([0, 0, 0, 0, ...PIXEL_FORMAT]);

const RAW = 0;
const COPY_RECT = 1;
const DESKTOP_SIZE = -223;

function takeInit(state: ReaderState): ScreenRead | null {
  if (state.buffer.byteLength < INIT_BYTES) {
    return null;
  }

  const nameBytes = readView(state).getUint32(20);
  const init = takeBytes(state, INIT_BYTES + nameBytes);

  if (init === null) {
    return null;
  }

  const view = new DataView(init.buffer, init.byteOffset);

  state.phase = 'messages';
  state.width = view.getUint16(0);
  state.height = view.getUint16(2);

  return {
    events: [{ kind: 'size', width: state.width, height: state.height }],
    replies: [
      SET_PIXEL_FORMAT,
      buildEncodings([COPY_RECT, RAW, DESKTOP_SIZE]),
      buildRequest(state, false),
    ],
  };
}

function readView(state: ReaderState): DataView {
  return new DataView(state.buffer.buffer, state.buffer.byteOffset, state.buffer.byteLength);
}

function buildEncodings(encodings: readonly number[]): Uint8Array<ArrayBuffer> {
  const message = new Uint8Array(4 + 4 * encodings.length);
  const view = new DataView(message.buffer);

  view.setUint8(0, 2);
  view.setUint16(2, encodings.length);

  for (const [index, encoding] of encodings.entries()) {
    view.setInt32(4 + 4 * index, encoding);
  }

  return message;
}

// Asks for the whole screen, or for what changes from now on.
function buildRequest(state: ReaderState, isIncremental: boolean): Uint8Array<ArrayBuffer> {
  const message = new Uint8Array(10);
  const view = new DataView(message.buffer);

  view.setUint8(0, 3);
  view.setUint8(1, Number(isIncremental));
  view.setUint16(6, state.width);
  view.setUint16(8, state.height);

  return message;
}

const NOTHING: ScreenRead = { events: [], replies: [] };

function takeMessage(state: ReaderState): ScreenRead | null {
  if (state.rectangles > 0) {
    return takeRectangle(state);
  }

  const [kind] = state.buffer;

  if (kind === undefined) {
    return null;
  }

  if (kind === 0) {
    const header = takeBytes(state, 4);

    if (header === null) {
      return null;
    }

    state.rectangles = new DataView(header.buffer, header.byteOffset).getUint16(2);

    return state.rectangles === 0 ? endUpdate(state) : NOTHING;
  }

  // a bell
  if (kind === 2) {
    takeBytes(state, 1);

    return NOTHING;
  }

  if (kind === 3) {
    return takeCutText(state);
  }

  throw new Error(`the screen sent a message of an unknown kind: ${String(kind)}`);
}

const RECTANGLE_BYTES = 12;

function takeRectangle(state: ReaderState): ScreenRead | null {
  if (state.buffer.byteLength < RECTANGLE_BYTES) {
    return null;
  }

  const view = readView(state);

  const area = {
    x: view.getUint16(0),
    y: view.getUint16(2),
    width: view.getUint16(4),
    height: view.getUint16(6),
  };

  const encoding = view.getInt32(8);
  const taken = takeBytes(state, RECTANGLE_BYTES + countBodyBytes(encoding, area));

  if (taken === null) {
    return null;
  }

  const event = toScreenEvent(encoding, area, taken.slice(RECTANGLE_BYTES));

  if (event.kind === 'size') {
    state.width = event.width;
    state.height = event.height;
  }

  state.rectangles -= 1;

  if (state.rectangles > 0) {
    return { events: [event], replies: [] };
  }

  const end = endUpdate(state);

  return { events: [event, ...end.events], replies: end.replies };
}

function countBodyBytes(encoding: number, area: Area): number {
  if (encoding === RAW) {
    return 4 * area.width * area.height;
  }

  return encoding === COPY_RECT ? 4 : 0;
}

function toScreenEvent(encoding: number, area: Area, body: Uint8Array): ScreenEvent {
  if (encoding === RAW) {
    return { kind: 'pixels', ...area, pixels: body };
  }

  if (encoding === COPY_RECT) {
    const view = new DataView(body.buffer, body.byteOffset);

    return { kind: 'copy', ...area, fromX: view.getUint16(0), fromY: view.getUint16(2) };
  }

  if (encoding === DESKTOP_SIZE) {
    return { kind: 'size', width: area.width, height: area.height };
  }

  throw new Error(`the screen sent pixels in an unknown form: ${String(encoding)}`);
}

function endUpdate(state: ReaderState): ScreenRead {
  return { events: [{ kind: 'drawn' }], replies: [buildRequest(state, true)] };
}

const CUT_TEXT_BYTES = 8;

function takeCutText(state: ReaderState): ScreenRead | null {
  if (state.buffer.byteLength < CUT_TEXT_BYTES) {
    return null;
  }

  const cut = takeBytes(state, CUT_TEXT_BYTES + readView(state).getUint32(4));

  if (cut === null) {
    return null;
  }

  const text = new TextDecoder('latin1').decode(cut.subarray(CUT_TEXT_BYTES));

  return { events: [{ kind: 'copied', text }], replies: [] };
}
