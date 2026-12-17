import { PORT_SCHEMAS } from '../conversation/port-schemas.ts';
import type { CallOperation } from '../types.ts';

const BATCH = 100;

// Every forgotten message's ID, read a page at a time in the conversation's own order.
export async function readForgottenIDs(call: CallOperation): Promise<Set<string>> {
  const ids = new Set<string>();

  let after: string | null = null;

  for (;;) {
    const input =
      after === null
        ? { forgotten: true, limit: BATCH }
        : { forgotten: true, afterMessageID: after, limit: BATCH };

    const read = await call('conversation.read', input);

    if (read.kind !== 'done') {
      throw new Error(`the forgotten messages could not be read: ${read.kind}`);
    }

    const page = PORT_SCHEMAS.messages.parse(read.value);

    for (const message of page) {
      ids.add(message.messageID);
    }

    const last = page.at(-1);

    if (page.length < BATCH || last === undefined) {
      return ids;
    }

    after = last.messageID;
  }
}
