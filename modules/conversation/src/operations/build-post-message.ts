import type { ApplyTx, NoIntent } from '@heynixie/kernel';
import { done } from '@heynixie/kernel';
import { z } from 'zod';
import { MESSAGE_SUBJECT_TYPE, POSTED_KIND } from '../constants.ts';
import { pastedSpans } from '../messages/pasted-spans.ts';
import type { ConversationKit, ConversationOptions, ConversationScope } from '../types.ts';

const TEXT_ISSUE = 'set text to the words of the message';
const KEY_ISSUE = 'set key to a string that names this one message, or leave it out';

const postInput = z.object(
  {
    text: z
      .string({ error: TEXT_ISSUE })
      .refine((text) => text.trim() !== '', { error: TEXT_ISSUE }),

    // The parts the author pasted or dropped in, so the model never takes them for their own words.
    pasted: pastedSpans.optional(),

    // Names this one message for its author, such as a client's message ID, so a retry posts once.
    key: z.string({ error: KEY_ISSUE }).min(1, { error: KEY_ISSUE }).optional(),
  },
  { error: TEXT_ISSUE },
);

// repeat is set only when the key was used before: same-text answers the first message, and
// other-text answers it too but means the caller reused the key for other words, which posts nothing.
const postOutput = z.object({
  messageID: z.string(),
  repeat: z.enum(['same-text', 'other-text']).optional(),
});

type PostOutput = z.infer<typeof postOutput>;

export type PostTx = ApplyTx<ConversationScope, NoIntent>;

interface PostedWords {
  readonly text: string;
  readonly sessionLabel?: string;
  readonly pasted?: z.infer<typeof pastedSpans>;
}

export interface PostedMessage extends PostedWords {
  readonly messageID: string;
}

// With a key, a repeat from the same actor posts nothing and answers the first message, even after
// a restart or a forget. The key is kept only as a keyed fingerprint.
export function buildPostMessage(
  kit: ConversationKit,
  readSessionLabel: ConversationOptions['readSessionLabel'] | null,

  // Tells the thread, in the same transaction. null while the loop polls the messages itself.
  told: ((tx: PostTx, posted: PostedMessage) => Promise<void>) | null = null,
) {
  return kit.operation({
    description: 'Posts a message in the conversation.',
    input: postInput,
    output: postOutput,
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
    describe: (input) => ({
      sentence: 'Post a message in the conversation',
      fields: [{ label: 'Message', value: input.text }],
      approveLabel: 'Post',
    }),
    apply: async (tx, input) => {
      const label = await readSessionLabel?.(tx.wired, tx.action.cause);

      const words = {
        text: input.text,
        ...(label === undefined || label === null ? {} : { sessionLabel: label }),
        ...(input.pasted === undefined ? {} : { pasted: input.pasted }),
      };

      if (input.key === undefined) {
        const messageID = await appendPosted(tx, words, null);

        await told?.(tx, { ...words, messageID });

        return done<PostOutput>({ messageID });
      }

      const keyDigest = tx.fingerprint(input.key);

      const first = await readKeyedPost(tx, keyDigest);

      if (first === undefined) {
        const messageID = await appendPosted(tx, words, keyDigest);

        await told?.(tx, { ...words, messageID });

        return done<PostOutput>({ messageID });
      }

      return done<PostOutput>({
        messageID: first.message_id,
        repeat: await readRepeat(tx, first.event_id, input.text),
      });
    },
  });
}

async function appendPosted(
  tx: PostTx,
  words: PostedWords,
  keyDigest: string | null,
): Promise<string> {
  const subject = tx.newSubject(MESSAGE_SUBJECT_TYPE);

  await tx.append({
    kind: POSTED_KIND,
    subject,
    payload: {
      ...words,
      ...(words.pasted === undefined ? {} : { pasted: words.pasted.map((span) => ({ ...span })) }),
    },
    ...(keyDigest === null ? {} : { clear: { keyDigest } }),
  });

  return subject.id;
}

function readKeyedPost(tx: PostTx, keyDigest: string) {
  return tx.db
    .selectFrom('conversation_posts')
    .innerJoin(
      'conversation_messages',
      'conversation_messages.message_id',
      'conversation_posts.message_id',
    )
    .select(['conversation_posts.message_id', 'conversation_messages.event_id'])
    .where('conversation_posts.actor_id', '=', tx.action.actor.id)
    .where('conversation_posts.key_digest', '=', keyDigest)
    .executeTakeFirst();
}

// A forgotten first message can't be compared, so its repeat counts as the same text.
async function readRepeat(
  tx: PostTx,
  eventID: string,
  text: string,
): Promise<'same-text' | 'other-text'> {
  const opened = await tx.readPayload(eventID);

  return opened.kind === 'present' && opened.payload['text'] !== text ? 'other-text' : 'same-text';
}
