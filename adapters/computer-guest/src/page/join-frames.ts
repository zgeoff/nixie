import type { PageControl } from '@heynixie/computer-wire';

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface FrameSnapshot {
  readonly title: string;
  readonly address: string;

  // the frame's words, with the place of each frame inside it as its index between two marks
  readonly text: string;
  readonly controls: readonly (Omit<PageControl, 'depth' | 'frame' | 'frameIndex' | 'point'> & {
    readonly box: Box;
  })[];

  // the number of the next new control name
  readonly next: number;

  // where each frame inside it shows, by the index of that frame
  readonly frames: readonly (Box & { readonly index: number })[];
  readonly view: { readonly width: number; readonly height: number };
}

export interface JoinedPage {
  readonly text: string;
  readonly controls: PageControl[];
}

// One text and one list of controls out of a page and the frames in it. The page is the first of
// them, and a frame that could not be read is null. A frame's words stand where the frame does.
export function joinFrames(frames: readonly (FrameSnapshot | null)[]): JoinedPage {
  const [top] = frames;

  if (top === undefined || top === null) {
    return { text: '', controls: [] };
  }

  const window: Box = { x: 0, y: 0, ...top.view };

  return joinFrame(frames, top, { depth: 0, frameIndex: 0, offset: window, shown: window, window });
}

// Where a frame's own corner is in the window, and the part of the window that shows it.
interface Place {
  // 0 for the page itself
  readonly depth: number;
  readonly frameIndex: number;
  readonly offset: Pick<Box, 'x' | 'y'>;
  readonly shown: Box;
  readonly window: Box;
}

const FRAME_MARK = String.fromCodePoint(0xe0_02);

function joinFrame(
  frames: readonly (FrameSnapshot | null)[],
  frame: FrameSnapshot,
  place: Place,
): JoinedPage {
  const controls = frame.controls.map((held) => {
    const { box, ...control } = held;

    return {
      ...control,
      frame: frame.address,
      ...(place.frameIndex === 0 ? {} : { frameIndex: place.frameIndex }),
      depth: place.depth,
      point: pickPoint(box, place),
    };
  });

  const inner = new Map(
    frame.frames.map((held) => {
      const found = frames[held.index] ?? null;
      const corner = { x: place.offset.x + held.x, y: place.offset.y + held.y };
      const shown = clipBox({ ...held, ...corner }, place.shown);

      const joined: JoinedPage =
        found === null
          ? { text: '', controls: [] }
          : joinFrame(frames, found, {
              depth: place.depth + 1,
              frameIndex: held.index,
              offset: corner,
              shown,
              window: place.window,
            });

      return [held.index, joined] as const;
    }),
  );

  const text = frame.text
    .split(FRAME_MARK)
    .map((part, index) => (index % 2 === 0 ? part : (inner.get(Number(part))?.text ?? '')))
    .join('');

  return { text, controls: [...controls, ...[...inner.values()].flatMap((one) => one.controls)] };
}

function pickPoint(box: Box, place: Place): PageControl['point'] {
  const x = place.offset.x + box.x + box.width / 2;
  const y = place.offset.y + box.y + box.height / 2;
  const shown = place.shown;

  const isShown =
    x >= shown.x && y >= shown.y && x < shown.x + shown.width && y < shown.y + shown.height;

  return isShown && box.width > 0 && box.height > 0
    ? { x: x / place.window.width, y: y / place.window.height }
    : null;
}

function clipBox(box: Box, limit: Box): Box {
  const x = Math.max(box.x, limit.x);
  const y = Math.max(box.y, limit.y);

  return {
    x,
    y,
    width: Math.max(0, Math.min(box.x + box.width, limit.x + limit.width) - x),
    height: Math.max(0, Math.min(box.y + box.height, limit.y + limit.height) - y),
  };
}
