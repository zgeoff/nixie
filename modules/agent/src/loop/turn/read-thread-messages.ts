import type { ThreadMessage } from '../../types.ts';
import type { StepRun } from './types.ts';

const PAGE_LIMIT = 100;

// Pages after the anchor until each wanted message is read or the thread runs out.
export async function readThreadMessages(
  run: StepRun,
  anchor: string | null,
  wantedIDs: readonly string[],
): Promise<ThreadMessage[]> {
  const messages: ThreadMessage[] = [];

  const missing = new Set(wantedIDs);

  let after = anchor;
  let isDone = false;

  while (!isDone) {
    const page = await run.thread.step.readPast(after, PAGE_LIMIT);

    messages.push(...page);

    for (const message of page) {
      missing.delete(message.messageID);
    }

    const last = page.at(-1);

    isDone = last === undefined || page.length < PAGE_LIMIT || missing.size === 0;
    after = last?.messageID ?? after;
  }

  return messages;
}
