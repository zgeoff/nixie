import type { SubjectRef } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { z } from 'zod';

// Does one action as the user, and returns its value.
type Act = (operation: string, input: unknown, cause?: readonly SubjectRef[]) => Promise<unknown>;

// What the user writes in the composer.
interface Draft {
  readonly text: string;
  readonly files?: readonly string[];
  readonly zone?: string;
  readonly writtenAtMs?: number;
}

const participantSchema = z.object({ inboxID: z.string() });

const threadSchema = z.object({
  threadID: z.string(),
  membershipVersion: z.number(),
  participants: z.array(participantSchema),
});

const listSchema = z.object({ items: z.array(threadSchema) });
const postedSchema = z.object({ messageID: z.string() });
const pageSchema = z.object({ messages: z.array(z.unknown()) });

// Opens, writes to and reads one thread, as the user's page does.
export function buildThreadClient(act: Act) {
  const readOpened = async () => {
    const answer = await act('conversation.list', {});

    const [thread] = listSchema.parse(answer).items;

    return thread ?? null;
  };

  // The thread, its agent's inbox and the cause of what the agent does there.
  const readThread = async () => {
    const thread = await readOpened();

    const inboxID = thread?.participants[0]?.inboxID;

    invariant(thread !== null && inboxID !== undefined, 'the user has opened a thread');

    return {
      threadID: thread.threadID,
      inboxID,
      cause: [
        { type: 'conversation.thread', id: thread.threadID },
        { type: 'threads.thread', id: inboxID },
      ],
    };
  };

  return {
    readThread,

    // Posts as the user, which opens the thread when there is none, and returns the message's ID.
    post: async (draft: Draft, cause: readonly SubjectRef[] = []) => {
      const { text, ...rest } = draft;

      const thread = await readOpened();

      const words = { ...rest, message: text };

      const posted =
        thread === null
          ? await act('conversation.create-thread', words, cause)
          : await act(
              'conversation.send',
              {
                ...words,
                threadID: thread.threadID,
                membershipVersion: thread.membershipVersion,
              },
              cause,
            );

      return postedSchema.parse(posted).messageID;
    },

    // The messages of the thread, or the page before one of them, oldest first.
    read: async (input: { readonly beforeMessageID?: string } = {}) => {
      const thread = await readThread();
      const page = await act('conversation.read-thread', { ...input, threadID: thread.threadID });

      return pageSchema.parse(page).messages;
    },
  };
}
