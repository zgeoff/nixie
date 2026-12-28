import { done, refuse } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import { toExactOptional } from '@zgeoff/std';
import type { ChatKit, ChatScope } from '../../chat/types.ts';
import { CONVERSATION_THREAD_ID } from '../../constants.ts';
import { MEMBERSHIP_SUBJECT, ORIGINAL_MEMBERSHIP_ID, THREAD_KINDS } from '../constants.ts';
import { readCaller } from '../read-caller.ts';
import { changeModelInput } from '../schema/change-model-input.ts';
import type { ChangeModelInput } from '../schema/change-model-input.ts';
import { changeModelOutput } from '../schema/change-model-output.ts';
import { changeModelRefusal } from '../schema/change-model-refusal.ts';
import type { Caller, ThreadParts } from '../types.ts';

const DESCRIPTION =
  'Changes your model in this thread from the next turn. Other participants keep their models.';

export function buildChangeModel(kit: ChatKit, parts: ThreadParts) {
  return kit.operation({
    description: DESCRIPTION,
    toolName: 'threads_change_model',
    input: changeModelInput,
    output: changeModelOutput,
    refusal: changeModelRefusal,
    describeRefusal: (refusal) =>
      refusal.kind === 'unknown-model'
        ? 'No model you can use has that name.'
        : 'There is no such thread and agent that you may change.',
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: (asked) => ({
      sentence: 'Change the model of a thread',
      fields: [{ label: 'Model', value: asked.model.model }],
      approveLabel: 'Change',
    }),
    apply: async (tx, asked) => {
      const caller = await readCaller(tx, parts.options, {
        actorID: tx.action.actor.id,
        cause: tx.action.cause,
      });

      const agentID = await parts.options.readAgentID(tx.wired);
      const membershipID = await readChangedMembershipID(tx, caller, { asked, agentID });

      if (membershipID === null || agentID === null) {
        return refuse({ kind: 'not-found' as const });
      }

      const isKnown = await parts.options.checkModel?.(tx.wired, asked.model);

      if (isKnown !== true) {
        return refuse({ kind: 'unknown-model' as const });
      }

      const subject = { type: MEMBERSHIP_SUBJECT, id: membershipID } as const;

      // The main chat's membership has a row only once something is kept for it.
      if (membershipID === ORIGINAL_MEMBERSHIP_ID) {
        await tx.append({
          kind: THREAD_KINDS.memberAdded,
          subject,
          clear: { threadID: CONVERSATION_THREAD_ID, agentID },
        });
      }

      await tx.append({
        kind: THREAD_KINDS.modelChosen,
        subject,
        clear: { model: toExactOptional(asked.model) },
      });

      return done({ model: asked.model.model, effective: 'next-turn' as const });
    },
  });
}

interface Change {
  readonly asked: ChangeModelInput;

  // The original agent's, or null with no binding.
  readonly agentID: string | null;
}

// The membership whose model the caller may change: the agent's own here, or any the user names.
async function readChangedMembershipID(
  tx: ReadTx<ChatScope>,
  caller: Caller,
  change: Change,
): Promise<string | null> {
  const asked = change.asked;

  if (asked.agentID !== undefined && asked.agentID !== change.agentID) {
    return null;
  }

  if (caller.kind === 'inbox') {
    const isOwn = asked.threadID === undefined || asked.threadID === caller.inbox.threadID;

    return isOwn ? caller.inbox.membershipID : null;
  }

  const threadID = asked.threadID;

  if (caller.kind !== 'user' || threadID === undefined || asked.agentID === undefined) {
    return null;
  }

  if (threadID === CONVERSATION_THREAD_ID) {
    return ORIGINAL_MEMBERSHIP_ID;
  }

  const row = await tx.db
    .selectFrom('conversation_memberships')
    .select('membership_id')
    .where('thread_id', '=', threadID)
    .where('agent_id', '=', asked.agentID)
    .executeTakeFirst();

  return row?.membership_id ?? null;
}
