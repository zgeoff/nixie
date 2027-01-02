import { toSentenceStart } from '@heynixie/agent';
import { done, field, refuse } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { CONVERSATION_THREAD_ID } from '../../constants.ts';
import { schemas } from '../../ordinary/schemas.ts';
import type { Participant } from '../../ordinary/types.ts';
import { AGENT_LEFT_TEXT, agentLeftRefusal } from '../schema/agent-left-refusal.ts';
import { UNKNOWN_THREAD_TEXT, unknownThreadRefusal } from '../schema/thread-control-refusal.ts';
import type { ChatKit, CreateConversationOptions } from '../types.ts';
import type { ChatThread } from './types.ts';

const outputSchema = z.object({ kind: z.literal('retrying') });

const refusal = z.discriminatedUnion('kind', [
  unknownThreadRefusal,
  agentLeftRefusal,
  z.object({ kind: z.literal('several-agents') }),
]);

// Wakes an agent after a turn that came to nothing, with no message of the user's. A turn that
// waits to try its model again tries at once.
export function buildChatRetry(
  kit: ChatKit,
  chat: ChatThread,
  options: Pick<CreateConversationOptions, 'ownerName' | 'ordinary'>,
) {
  const agentType = options.ordinary?.agentSubjectType;
  const agentID = agentType === undefined ? z.string().min(1) : field.id(agentType);

  return kit.operation({
    description: 'Tries again after a turn in a thread failed, or while it waits to try again.',
    input: z.strictObject({
      threadID: schemas.threadIDInput,
      agentID: agentID
        .optional()
        .describe(
          'The ID of the agent whose turn to try again. Leave it out when one agent is in the thread.',
        ),
    }),
    output: outputSchema,
    refusal,
    describeRefusal: (refused) =>
      match(refused)
        .with({ kind: 'unknown-thread' }, () => UNKNOWN_THREAD_TEXT)
        .with({ kind: 'agent-left' }, () => AGENT_LEFT_TEXT)
        .with(
          { kind: 'several-agents' },
          () => 'Several agents are in this thread. Name the one to try again with agentID.',
        )
        .exhaustive(),
    impact: () => ({
      changesData: true,
      undoable: false,
      destinations: [],
      widensAccess: false,
    }),
    describe: () => ({ sentence: 'Try the conversation again', fields: [] }),
    apply: async (tx, input) => {
      const threadID = input.threadID;

      const hasThread = await chat.readHasThread(tx.wired, threadID);

      if (!hasThread) {
        return refuse({ kind: 'unknown-thread' } as const);
      }

      const picked = pickRetryInboxID({
        inboxIDs: await chat.readTurnInboxIDs(tx.wired, threadID),
        participants: await chat.readParticipants(tx.wired, threadID),
        agentID: input.agentID,
      });

      if (picked.kind !== 'inbox') {
        return refuse(picked);
      }

      if (threadID === CONVERSATION_THREAD_ID) {
        await chat.open(tx.wired);
      }

      await chat.deliver(tx.wired, picked.inboxID, 'retried', {
        key: `retried/${tx.newID()}`,
        value: { ownerName: toSentenceStart(options.ownerName) },

        wake: true,
        from: { action: tx.action },
      });

      return done({ kind: 'retrying' });
    },
  });
}

interface RetryChoice {
  // of each agent that can take a turn in the thread
  readonly inboxIDs: readonly string[];
  readonly participants: readonly Pick<Participant, 'agentID' | 'inboxID'>[];
  readonly agentID: string | undefined;
}

// The named agent's inbox, or the one inbox when the thread has one agent.
function pickRetryInboxID(choice: RetryChoice) {
  const inboxIDs =
    choice.agentID === undefined
      ? choice.inboxIDs
      : choice.participants.flatMap((participant) =>
          participant.agentID === choice.agentID && choice.inboxIDs.includes(participant.inboxID)
            ? [participant.inboxID]
            : [],
        );

  const [inboxID] = inboxIDs;

  if (inboxID === undefined) {
    return { kind: 'agent-left' } as const;
  }

  return inboxIDs.length === 1
    ? ({ kind: 'inbox', inboxID } as const)
    : ({ kind: 'several-agents' } as const);
}
