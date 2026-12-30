import { done, refuse } from '@heynixie/kernel';
import type { ActionOrigin, WriteTx } from '@heynixie/kernel';
import { z } from 'zod';
import type { ChatKit, ChatScope } from '../chat/types.ts';
import { ORDINARY_KINDS } from './ordinary-projection.ts';
import { readAuthor } from './read-author.ts';
import { readParticipants } from './read-participants.ts';
import { schemas } from './schemas.ts';
import type { OrdinaryOptions } from './types.ts';

const modelInput = z.string().min(1).describe('A model named by models_list for this agent.');
const refusal = z.object({ kind: z.enum(['no-participant', 'unknown-model']) });

export function buildModelOperations(kit: ChatKit, options: OrdinaryOptions) {
  return {
    'conversation.change-own-model': kit.operation({
      toolName: 'threads_change_model',
      description: 'Changes your model in a thread. Your next turn there uses the new model.',
      input: z.object({ model: modelInput, threadID: schemas.threadIDInput.optional() }),
      output: schemas.participantSchema,
      refusal,
      describeRefusal,
      impact,
      describe: () => ({ sentence: 'Change the model in a thread', fields: [] }),
      apply: async (tx, input) => {
        const source = await readAuthor(tx, tx.action, options);

        if (source?.author.kind !== 'agent') {
          return refuse({ kind: 'no-participant' } as const);
        }

        return writeModel(
          tx,
          {
            threadID: input.threadID ?? source.originThreadID,
            agentID: source.author.agentID,
            model: input.model,
          },
          tx.action,
          options,
        );
      },
    }),
    'conversation.change-model': kit.operation({
      description: 'Changes the model an agent uses in a thread.',
      input: z.object({
        model: modelInput.nullable().describe('A named model, or null to use the agent’s default.'),
        threadID: schemas.threadIDInput,
        agentID: z.string().min(1),
      }),
      output: schemas.participantSchema,
      refusal,
      describeRefusal,
      impact,
      describe: () => ({ sentence: 'Change the model in a thread', fields: [] }),
      apply: (tx, input) =>
        tx.action.actor.id === options.userID
          ? writeModel(tx, input, tx.action, options)
          : refuse({ kind: 'no-participant' } as const),
    }),
  };
}

function describeRefusal(refused: z.infer<typeof refusal>): string {
  return refused.kind === 'no-participant'
    ? 'Choose a thread where the agent takes part.'
    : 'Choose a model available to this agent.';
}

interface ModelTarget {
  readonly threadID?: string | undefined;
}

function impact(input: ModelTarget) {
  return {
    changesData: true,
    undoable: true,
    destinations: [],
    widensAccess: false,
    uses:
      input.threadID === undefined
        ? []
        : [{ type: 'conversation.thread', id: input.threadID } as const],
  };
}

interface ModelWrite {
  readonly threadID: string | null;
  readonly agentID: string;
  readonly model: string | null;
}

async function writeModel(
  tx: WriteTx<ChatScope>,
  input: ModelWrite,
  action: ActionOrigin,
  options: OrdinaryOptions,
) {
  const participants = input.threadID === null ? [] : await readParticipants(tx, input.threadID);
  const participant = participants.find((one) => one.agentID === input.agentID);

  if (participant === undefined) {
    return refuse({ kind: 'no-participant' } as const);
  }

  const agent = await options.resolveAgent(
    tx.wired,
    { agentID: input.agentID, ...(input.model === null ? {} : { model: input.model }) },
    action,
  );

  if (agent?.agentID !== participant.agentID) {
    return refuse({ kind: 'unknown-model' } as const);
  }

  if (participant.model !== input.model) {
    await tx.append({
      kind: ORDINARY_KINDS.modelChanged,
      subject: { type: 'conversation.membership', id: participant.membershipID },
      clear: { model: input.model },
    });
  }

  return done({ ...participant, model: input.model });
}
