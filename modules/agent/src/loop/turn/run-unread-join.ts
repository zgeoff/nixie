import { readThreadRecords } from '../state/read-thread-records.ts';
import { hasStartedFresh } from './pick-current-transcript.ts';
import { collectOpenTurn } from './pick-step.ts';
import { readCurrentWords } from './read-current-words.ts';
import type { StepRun } from './types.ts';
import { writeInputs } from './write-inputs.ts';
import { writeNews } from './write-news.ts';

// Adds the messages that came since the turn opened, so its next request reads them. Returns whether
// the records changed. They come with the news since the model was last told, as a turn's first do.
export async function runUnreadJoin(run: StepRun, turnID: string): Promise<boolean> {
  const step = run.thread.step;

  const unread = await step.readUnread();

  if (unread.length === 0) {
    return false;
  }

  const definitions = await run.readDefinitions();

  return run.ctx.write(async (tx) => {
    // The user may have started afresh or interrupted the turn since its records were read, and then
    // these messages are for the next one.
    const records = await readThreadRecords(tx, run.thread.threadID);

    const turn = collectOpenTurn(records)?.records ?? [];

    if (hasStartedFresh(turn) || turn.some((record) => record.kind === 'interrupt')) {
      return true;
    }

    const messages = await readCurrentWords(tx, unread);

    const hasWords = messages.some((message) => message.text !== null);

    await step.take(tx.wired, messages);

    if (hasWords) {
      await writeNews(tx, run, { turnID, messages }, definitions);
    }

    await writeInputs(tx, run.thread, { turnID, messages, zone: run.runtime.timeZone });

    return hasWords;
  });
}
