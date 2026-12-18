import { done } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { CONVERSATION_THREAD_ID } from '../constants.ts';
import type { HomeUses } from '../home/build-home-uses.ts';
import { toConversationMessage } from '../messages/to-conversation-message.ts';
import type { ConversationScope } from '../types.ts';

const MESSAGE_ID_ISSUE = 'set messageID to an ID that conversation.post or conversation.read gave';

const forgetInput = z.object(
  { messageID: z.string({ error: MESSAGE_ID_ISSUE }).min(1, { error: MESSAGE_ID_ISSUE }) },
  { error: MESSAGE_ID_ISSUE },
);

// A record a forgotten message copied. Forgetting the message leaves the record itself untouched.
// sender is the name the app gave the receiver that delivered the copy.
const sourceSchema = z.object({ sender: z.string(), type: z.string(), id: z.string() });

const forgetOutput = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('forgotten'), sources: z.array(sourceSchema) }),
  z.object({ kind: z.literal('already-forgotten') }),
  z.object({ kind: z.literal('not-found') }),
]);

export type Forgotten = z.infer<typeof forgetOutput>;

// Erases what the message says, and what the kernel's forget follows from it. The message keeps its
// place, author and time. A delivered copy leaves its source and names it.
export function buildForgetMessage(
  uses: HomeUses,
): Operation<ConversationScope, z.infer<typeof forgetInput>, Forgotten> {
  return {
    description: 'Forgets a message: erases its words and the records that copied them.',
    input: forgetInput,
    output: forgetOutput,
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
    describe: async (input, tx) => {
      const shown = await readShownText(tx, uses, input.messageID);

      return {
        sentence: 'Forget a message and the records it copied',
        fields: [{ label: 'Message', value: shown.text }],
        approveLabel: 'Forget',
        ...(shown.isSpent ? { approvingChangesNothing: true } : {}),
      };
    },
    apply: async (tx, input) => {
      const forgotten = await uses.home.forgetMessage(
        tx.wired,
        CONVERSATION_THREAD_ID,
        input.messageID,
      );

      if (forgotten.kind !== 'forgotten') {
        return done(forgotten);
      }

      const sources = forgotten.copies.map((copied) => ({
        sender: forgotten.sender,
        type: copied.type,
        id: copied.id,
      }));

      return done({ kind: 'forgotten', sources });
    },
  };
}

// The words the forget would remove. A message already gone leaves the forget nothing to do.
async function readShownText(
  tx: ReadTx<ConversationScope>,
  uses: HomeUses,
  messageID: string,
): Promise<{ readonly text: string; readonly isSpent: boolean }> {
  const [found] = await uses.home.readRecord(tx.wired, CONVERSATION_THREAD_ID, {
    messageID,
    limit: 1,
  });

  const message = found === undefined ? null : toConversationMessage(found);

  if (message === null || message.state === 'forgotten') {
    return { text: 'gone, or already forgotten', isSpent: true };
  }

  return message.state === 'present'
    ? { text: message.text, isSpent: false }
    : { text: 'could not be opened', isSpent: false };
}
