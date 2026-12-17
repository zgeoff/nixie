import type { ReadTx } from '@heynixie/kernel';
import { done } from '@heynixie/kernel';
import { z } from 'zod';
import { MESSAGE_SUBJECT_TYPE } from '../constants.ts';
import { parseMessagePayload } from '../messages/parse-message-payload.ts';
import type { ConversationKit, ConversationScope } from '../types.ts';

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

// Erases every event about the message, and what the kernel's forget follows from it; the message
// keeps its place, author and time. A delivered copy leaves its source and names it.
export function buildForgetMessage(kit: ConversationKit) {
  return kit.operation({
    description: 'Forgets a message: erases its words and the records that copied them.',
    input: forgetInput,
    output: forgetOutput,
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
    describe: async (input, tx) => {
      const shown = await readShownText(tx, input.messageID);

      return {
        sentence: 'Forget a message and the records it copied',
        fields: [{ label: 'Message', value: shown.text }],
        approveLabel: 'Forget',
        ...(shown.isSpent ? { approvingChangesNothing: true } : {}),
      };
    },
    apply: async (tx, input) => {
      const row = await readMessageRow(tx, input.messageID);

      if (row === undefined) {
        return done({ kind: 'not-found' as const });
      }

      if (row.forgotten === 1) {
        return done({ kind: 'already-forgotten' as const });
      }

      const sources =
        row.author_kind === 'sender' ? await readSources(tx, input.messageID, row.author) : [];

      await tx.forget({ type: MESSAGE_SUBJECT_TYPE, id: input.messageID });

      return done({ kind: 'forgotten' as const, sources });
    },
  });
}

// The words the forget would remove. A message already gone leaves the forget nothing to do.
async function readShownText(
  tx: ReadTx<ConversationScope>,
  messageID: string,
): Promise<{ readonly text: string; readonly isSpent: boolean }> {
  const row = await readMessageRow(tx, messageID);

  if (row === undefined || row.forgotten === 1) {
    return { text: 'gone, or already forgotten', isSpent: true };
  }

  const opened = await tx.readPayload(row.event_id);

  const parsed =
    opened.kind === 'present' ? parseMessagePayload(opened.payload, row.event_id) : opened;

  if (parsed.kind === 'erased') {
    return { text: 'gone, or already forgotten', isSpent: true };
  }

  return parsed.kind === 'present'
    ? { text: parsed.text, isSpent: false }
    : { text: 'could not be opened', isSpent: false };
}

function readMessageRow(tx: ReadTx<ConversationScope>, messageID: string) {
  return tx.db
    .selectFrom('conversation_messages')
    .selectAll()
    .where('message_id', '=', messageID)
    .executeTakeFirst();
}

async function readSources(tx: ReadTx<ConversationScope>, messageID: string, sender: string) {
  const rows = await tx.db
    .selectFrom('conversation_sources')
    .select(['source_type', 'source_id'])
    .where('message_id', '=', messageID)
    .orderBy('source_type')
    .orderBy('source_id')
    .execute();

  return rows.map((source) => ({ sender, type: source.source_type, id: source.source_id }));
}
