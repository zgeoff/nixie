import type { WiredRead } from '@heynixie/kernel';
import { findMessageType } from '@heynixie/threads';
import type { RecordedMessage } from '@heynixie/threads';
import type { MomentOptions, Stretch } from '../types.ts';
import { pickPlainText } from './pick-plain-text.ts';

const BATCH = 100;

export interface MessagePage {
  readonly messages: readonly RecordedMessage[];

  // The place that the read reached, or null when it reached the end of the stretch.
  readonly reachedSeq: number | null;
}

// The next messages of the stretch, oldest first.
export async function readStretchMessages(
  wired: WiredRead,
  options: Pick<MomentOptions, 'readRecord'>,
  stretch: Stretch,
): Promise<MessagePage> {
  const read = await options.readRecord(wired, stretch.threadID, {
    fromSeq: stretch.firstSeq,
    toSeq: stretch.lastSeq,
    limit: BATCH,
  });

  return {
    messages: read.filter((message) => !isPageMark(message)),
    reachedSeq: read.length < BATCH ? null : (read.at(-1)?.seq ?? null),
  };
}

export async function countStretchMessages(
  wired: WiredRead,
  options: Pick<MomentOptions, 'readRecord'>,
  stretch: Stretch,
): Promise<number> {
  let count = 0;
  let firstSeq = stretch.firstSeq;

  for (;;) {
    const page = await readStretchMessages(wired, options, { ...stretch, firstSeq });

    count += page.messages.length;

    if (page.reachedSeq === null) {
      return count;
    }

    firstSeq = page.reachedSeq + 1;
  }
}

// Something the user's page alone draws and that says nothing, such as the line where they started
// the conversation fresh.
function isPageMark(message: RecordedMessage): boolean {
  return (
    message.state === 'present' &&
    findMessageType(message)?.isForUser === true &&
    pickPlainText(message) === null
  );
}
