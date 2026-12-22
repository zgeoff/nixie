import type { StepRun, ThreadStep } from './types.ts';
import { writeInputs } from './write-inputs.ts';

// Adds the messages that came since the turn opened, so its next request reads them. Returns whether
// any had words.
export async function runUnreadJoin(
  run: StepRun,
  step: ThreadStep,
  turnID: string,
): Promise<boolean> {
  const unread = await step.readUnread();

  if (unread.length === 0) {
    return false;
  }

  await run.ctx.write(async (tx) => {
    await step.take(tx.wired, unread);

    await writeInputs(tx, run.thread, turnID, unread);
  });

  return unread.some((message) => message.text !== null);
}
