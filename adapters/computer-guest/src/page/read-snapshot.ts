import type { Frame, Page } from 'playwright-core';
import { z } from 'zod';
import { FRAME_ATTRIBUTE } from '../browser/constants.ts';
import { buildSnapshotScript } from './build-snapshot-script.ts';
import type { FrameSnapshot } from './join-frames.ts';
import { toFrameAddress } from './to-frame-address.ts';

export interface SnapshotAsk {
  // the number of the next new control name
  readonly firstNew: number;

  // Reads no control and none of the words that a person can edit, such as those of a rich-text box.
  readonly isWordsOnly?: boolean;
}

export interface PageSnapshot {
  readonly frames: readonly Frame[];

  // of each frame in turn, and null for one that closed or never answered
  readonly snapshots: readonly (FrameSnapshot | null)[];

  // the number of the next new control name
  readonly nextControl: number;
}

// more frames and controls than a person could look over
const FRAME_LIMIT = 40;
const CONTROL_LIMIT = 3000;

// Reads the page and every frame in it, the page first, and names their new controls in one run.
export async function readSnapshot(page: Page, ask: SnapshotAsk): Promise<PageSnapshot> {
  const frames = page.frames().slice(0, FRAME_LIMIT);

  await Promise.all(frames.map((frame, index) => writeFrameIndex(frame, index)));

  const snapshots: (FrameSnapshot | null)[] = [];
  const taken: string[] = [];
  let next = ask.firstNew;

  for (const frame of frames) {
    const isWordsOnly = ask.isWordsOnly === true;
    const limit = isWordsOnly ? 0 : CONTROL_LIMIT - taken.length;
    const script = buildSnapshotScript({ next, taken, limit, isWordsOnly });

    // a page that can't be read fails the whole read
    const snapshot =
      frame === page.mainFrame()
        ? await evaluateSnapshot(frame, script)
        : await readInnerFrame(frame, script);

    snapshots.push(snapshot);

    if (snapshot !== null) {
      taken.push(...snapshot.controls.map((control) => control.control));

      next = snapshot.next;
    }
  }

  return { frames, snapshots, nextControl: next };
}

// An element, as far as a note on it needs.
interface Marked {
  readonly setAttribute: (name: string, value: string) => void;
}

// Notes on the element that embeds a frame which frame it is, because the page inside it can't say.
async function writeFrameIndex(frame: Frame, index: number): Promise<void> {
  if (frame.parentFrame() === null) {
    return;
  }

  try {
    const element = await frame.frameElement();

    await element.evaluate(
      (embedding: Marked, [name, value]) => {
        embedding.setAttribute(name, value);
      },
      [FRAME_ATTRIBUTE, String(index)] as const,
    );

    await element.dispose();
  } catch {
    // the frame closed meanwhile, so it holds nothing to read
  }
}

const boxSchema = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
});

const controlSchema = z.object({
  control: z.string(),
  role: z.string(),
  name: z.string(),
  value: z.string().nullable(),
  address: z.string().nullable(),
  isPlainLink: z.boolean(),
  takesPassword: z.boolean(),
  box: boxSchema,
});

const frameSchema = boxSchema.extend({ index: z.number() });

const snapshotSchema = z.object({
  title: z.string(),
  text: z.string(),
  controls: z.array(controlSchema),
  frames: z.array(frameSchema),
  next: z.number(),
  view: z.object({ width: z.number(), height: z.number() }),
});

async function evaluateSnapshot(frame: Frame, script: string): Promise<FrameSnapshot> {
  // read first, so that a page which changes its address meanwhile keeps the one its words had
  const address = toFrameAddress(frame);

  const json: unknown = await frame.evaluate(script);

  return { ...snapshotSchema.parse(JSON.parse(String(json))), address };
}

const INNER_FRAME_LIMIT_MS = 3000;

async function readInnerFrame(frame: Frame, script: string): Promise<FrameSnapshot | null> {
  const late = Promise.withResolvers<null>();

  const timer = setTimeout(() => {
    late.resolve(null);
  }, INNER_FRAME_LIMIT_MS);

  try {
    return await Promise.race([evaluateSnapshot(frame, script), late.promise]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
