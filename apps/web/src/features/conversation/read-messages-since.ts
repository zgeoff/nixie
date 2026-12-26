import type { InputOf } from '@heynixie/contract';
import type { Message } from './types.ts';

type ReadInput = InputOf<'conversation.read'>;

// Every message after the newest one shown, a page at a time. With none shown, as in an empty
// conversation or while the first page still loads, it reads the newest page, which holds any
// message that arrived. It reads no further page once the caller no longer wants one.
export async function readMessagesSince(
  newestShown: string | null,
  pageSize: number,
  readPage: (input: ReadInput) => Promise<readonly Message[]>,
  isWanted: () => boolean,
): Promise<readonly Message[]> {
  if (newestShown === null) {
    return readPage({ newest: true, limit: pageSize });
  }

  const collected: Message[] = [];
  let after: string | null = newestShown;

  while (after !== null && isWanted()) {
    const read = await readPage({ afterMessageID: after, limit: pageSize });

    collected.push(...read);

    after = read.length < pageSize ? null : (read.at(-1)?.messageID ?? null);
  }

  return collected;
}
