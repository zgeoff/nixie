import type { CDPSession, Frame } from 'playwright-core';
import { z } from 'zod';

const treeSchema = z.object({
  // the browser's own words, which no page can change
  frame: z.object({ id: z.string(), url: z.string(), securityOrigin: z.string() }),

  // the frames in it that run in the same process
  get childFrames() {
    return z.array(treeSchema).optional();
  },
});

export type FrameTree = z.infer<typeof treeSchema>;

const treeAnswerSchema = z.object({ frameTree: treeSchema });

// The browser's own tree of a frame and the frames in it. Null for a frame that closed or that can't
// be told from the ones beside it.
export async function readFrameTree(frame: Frame): Promise<FrameTree | null> {
  const session = await openSession(frame);

  if (session === null) {
    return readSharedTree(frame);
  }

  try {
    const answer = await session.send('Page.getFrameTree');

    return treeAnswerSchema.parse(answer).frameTree;
  } finally {
    await session.detach();
  }
}

// The browser gives a session to a page and to each frame that runs apart from the page around it.
// It refuses one to any other frame, which the session of the page around it reaches.
async function openSession(frame: Frame): Promise<CDPSession | null> {
  try {
    return await frame.page().context().newCDPSession(frame);
  } catch {
    return null;
  }
}

// No name of a frame is the same in the driver and in the browser, so its place among the frames
// beside it finds it, as long as the two lists agree.
async function readSharedTree(frame: Frame): Promise<FrameTree | null> {
  const parent = frame.parentFrame();

  if (parent === null) {
    return null;
  }

  const around = await readFrameTree(parent);
  const beside = await listSharedFrames(parent);

  const listed = around?.childFrames ?? [];

  // the browser's address of a frame leaves out the part after the hash
  const isSameList =
    listed.length === beside.length &&
    listed.every((tree, index) => tree.frame.url === beside[index]?.url().split('#')[0]);

  return isSameList ? (listed[beside.indexOf(frame)] ?? null) : null;
}

async function listSharedFrames(parent: Frame): Promise<Frame[]> {
  const shared: Frame[] = [];

  for (const child of parent.childFrames()) {
    const session = await openSession(child);

    if (session === null) {
      shared.push(child);
    } else {
      await session.detach();
    }
  }

  return shared;
}
