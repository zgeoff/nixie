import type { CDPSession } from 'playwright-core';
import { z } from 'zod';

const worldSchema = z.object({ executionContextId: z.number() });
const evaluatedSchema = z.object({ result: z.object({ value: z.unknown() }) });

// Runs a script in one frame, in a world of its own.
export async function evaluateInFrame(
  session: CDPSession,
  frameID: string,
  script: string,
): Promise<unknown> {
  const worldAnswer = await session.send('Page.createIsolatedWorld', {
    frameId: frameID,
    worldName: 'nixie-screen',
  });

  const world = worldSchema.parse(worldAnswer);

  const evaluatedAnswer = await session.send('Runtime.evaluate', {
    expression: script,
    contextId: world.executionContextId,
    returnByValue: true,
  });

  return evaluatedSchema.parse(evaluatedAnswer).result.value;
}

const treeSchema = z.object({
  frame: z.object({ id: z.string() }),
  get childFrames() {
    return z.array(treeSchema).optional();
  },
});

type FrameTree = z.infer<typeof treeSchema>;

const treeAnswerSchema = z.object({ frameTree: treeSchema });

// The frames that a session reaches, its own first.
export async function readFrameIDs(session: CDPSession): Promise<readonly string[]> {
  const answer = await session.send('Page.getFrameTree');

  return listFrameIDs(treeAnswerSchema.parse(answer).frameTree);
}

function listFrameIDs(tree: FrameTree): readonly string[] {
  return [tree.frame.id, ...(tree.childFrames ?? []).flatMap((child) => listFrameIDs(child))];
}
