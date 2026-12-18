import { done } from '@heynixie/kernel';
import type { Operation, WriteTx } from '@heynixie/kernel';
import { text as textType } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { CONVERSATION_THREAD_ID } from '../constants.ts';
import { openHome } from '../home/build-home-uses.ts';
import type { HomeUses } from '../home/build-home-uses.ts';
import { pastedSpans } from '../messages/pasted-spans.ts';
import type { ConversationOptions, ConversationScope } from '../types.ts';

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

    // The IANA zone of the author's device, which the model reads the message's time in. A zone that
    // the runtime doesn't know shows as the owner's own, and never refuses the message.
    zone: z.string().max(64).optional(),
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

// With a key, a repeat from the same actor posts nothing and answers the first message, even after
// a restart or a forget. The key is kept only as a keyed fingerprint.
export function buildPostMessage(
  uses: HomeUses,
  readSessionLabel: ConversationOptions['readSessionLabel'] | null,
): Operation<ConversationScope, z.infer<typeof postInput>, PostOutput> {
  return {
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

      const session = pickLine(label ?? '');
      const key = input.key === undefined ? tx.action.id : tx.fingerprint(input.key);

      await openHome(tx, uses);

      const delivered = await uses.threads.deliver(tx.wired, CONVERSATION_THREAD_ID, 'text', {
        key: `${tx.action.actor.id}/${key}`,
        value: {
          text: input.text,
          files: [],
          ...(input.pasted === undefined ? {} : { pasted: input.pasted }),
          ...(input.zone === undefined ? {} : { zone: input.zone }),
          ...(session === '' ? {} : { session }),
        },
        copies: [],
        wake: true,
        from: { action: tx.action },
      });

      invariant(delivered.kind === 'accepted', 'the conversation never ends and is open');

      const messageID = delivered.messageID;

      return delivered.isRepeat === true
        ? done({ messageID, repeat: await readRepeat(tx, uses, messageID, input.text) })
        : done({ messageID });
    },
  };
}

function pickLine(label: string): string {
  return label.replaceAll(/\s+/gu, ' ').trim();
}

// A forgotten first message can't be compared, so its repeat counts as the same text.
async function readRepeat(
  tx: WriteTx<ConversationScope>,
  uses: HomeUses,
  messageID: string,
  posted: string,
): Promise<'same-text' | 'other-text'> {
  const [first] = await uses.home.readRecord(tx.wired, CONVERSATION_THREAD_ID, {
    messageID,
    limit: 1,
  });

  const value = first?.state === 'present' && textType.is(first) ? first.value : null;

  return value !== null && value.text !== posted ? 'other-text' : 'same-text';
}
