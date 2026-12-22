import type { StepRun, ThreadStep } from './types.ts';
import { writeInputs } from './write-inputs.ts';
import { writeNews } from './write-news.ts';

// Adds the messages that came since the turn opened, so its next request reads them. Returns whether
// any had words. They come with the news since the model was last told, as a turn's first ones do.
export async function runUnreadJoin(
  run: StepRun,
  step: ThreadStep,
  turnID: string,
): Promise<boolean> {
  const unread = await step.readUnread();

  if (unread.length === 0) {
    return false;
  }

  const hasWords = unread.some((message) => message.text !== null);

  await run.ctx.write(async (tx) => {
    await step.take(tx.wired, unread);

    if (step.start !== null && hasWords) {
      await writeNews(tx, run, step.start, { turnID, messages: unread });
    }

    await writeInputs(tx, run.thread, turnID, unread);
  });

  return hasWords;
}
