import type { ModelThreads } from '@heynixie/agent';
import { done, field, refuse } from '@heynixie/kernel';
import type { ApplyTx, NoIntent, ReadTx } from '@heynixie/kernel';
import type { StoppedTrigger } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { z } from 'zod';
import type { ChatKit, ChatScope } from '../chat/types.ts';
import { ORDINARY_KINDS } from './ordinary-projection.ts';
import { readActiveParticipants } from './read-active-participants.ts';
import { readAudience } from './read-audience.ts';
import { readAuthor } from './read-author.ts';
import type { HistoryQuery } from './read-history.ts';
import { schemas } from './schemas.ts';
import type { DeliverOrdinary, OrdinaryMessage, OrdinaryOptions, Participant } from './types.ts';
import { writeMembershipOpened } from './write-membership-opened.ts';

const targetThread = schemas.threadIDInput.describe(
  'The thread ID from threads_list. Leave it out to use the thread you are in.',
);

const share = z
  .array(field.id('conversation.message'))
  .optional()
  .describe(
    'Earlier message IDs from threads_read to share with this agent. Leave out to share none.',
  );

const removal = z.object({
  membershipID: field
    .id('conversation.membership')
    .describe('The membership ID of the participant to remove, from threads_read or threads_list.'),
  threadID: targetThread.optional(),
});

const clientRemoval = removal.extend({ threadID: schemas.threadIDInput });

const added = z.object({
  threadID: z.string(),
  agentID: z.string(),
  membershipID: z.string(),
  membershipVersion: z.number(),
});

const stoppedTriggers = z.array(
  z.object({
    triggerID: field.id('threads.wait'),
    threadID: z.string(),
    note: z.string().nullable(),
  }),
);

const removed = added.omit({ agentID: true }).extend({ joined: z.literal(false), stoppedTriggers });

const removalPreview = added.omit({ membershipVersion: true }).extend({
  pendingActions: z.number(),
  stoppedTriggers,
});

const refusal = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('unknown-author') }),
  z.object({ kind: z.literal('unknown-thread') }),
  z.object({ kind: z.literal('unknown-agent') }),
  z.object({ kind: z.literal('already-participating') }),
  z.object({ kind: z.literal('unknown-share'), messageID: z.string() }),
  z.object({ kind: z.literal('stale-membership') }),
  z.object({ kind: z.literal('last-participant') }),
  z.object({ kind: z.literal('no-file'), fileID: z.string() }),
  z.object({ kind: z.literal('too-many-files'), fileID: z.string() }),
]);

interface Dependencies {
  readonly chat: Pick<ModelThreads, 'open' | 'stopTurn'>;
  readonly options: OrdinaryOptions;
  readonly deliver: DeliverOrdinary;
  readonly readHistory: (tx: ReadTx<ChatScope>, query: HistoryQuery) => Promise<OrdinaryMessage[]>;
}

export function buildMembershipOperations(kit: ChatKit, deps: Dependencies) {
  const agentType = deps.options.agentSubjectType;

  const agentID = (agentType === undefined ? z.string().min(1) : field.id(agentType)).describe(
    'The ID of the agent you want to add, such as agn_4t9q.',
  );

  const addition = z.object({ agentID, threadID: targetThread.optional(), share });
  const clientAddition = addition.extend({ threadID: schemas.threadIDInput });

  return {
    'conversation.add-agent-to-thread': kit.operation({
      toolName: 'threads_add_agent',
      description:
        'Adds an agent to a thread and returns its membership ID. Use share to let the agent see selected earlier messages. Joining alone starts no turn.',
      input: addition,
      output: added,
      refusal,
      describeRefusal,
      impact: buildAdditionImpact,
      describe: buildAdditionDescription,
      apply: (tx, input) => writeAddition(tx, input, deps, false),
    }),
    'conversation.remove-agent-from-thread': kit.operation({
      toolName: 'threads_remove_agent',
      description:
        'Removes a participant from a thread and stops its work there. The triggers that wake it alone stop too, and are returned. Use the membership ID from the current participant list. At least one participant must stay.',
      input: removal,
      output: removed,
      refusal,
      describeRefusal,
      impact: buildRemovalImpact,
      describe: (input, tx) => readRemovalDescription(tx, input, deps.options),
      apply: (tx, input) => writeRemoval(tx, input, deps, false),
    }),
    'conversation.add-agent': kit.operation({
      description: 'Adds an agent to a thread and optionally shares earlier messages.',
      input: clientAddition,
      output: added,
      refusal,
      describeRefusal,
      impact: buildAdditionImpact,
      describe: buildAdditionDescription,
      apply: (tx, input) => writeAddition(tx, input, deps, true),
    }),
    'conversation.remove-agent': kit.operation({
      description: 'Removes an agent from a thread and stops its work there.',
      input: clientRemoval,
      output: removed,
      refusal,
      describeRefusal,
      impact: buildRemovalImpact,
      describe: (input, tx) => readRemovalDescription(tx, input, deps.options),
      apply: (tx, input) => writeRemoval(tx, input, deps, true),
    }),
    'conversation.read-removal-preview': kit.operation({
      description: 'Shows what a participant has pending before you remove them from a thread.',
      input: clientRemoval,
      output: removalPreview,
      refusal,
      describeRefusal,
      impact: () => ({
        changesData: false,
        undoable: true,
        destinations: [],
        widensAccess: false,
      }),
      describe: () => ({ sentence: 'Preview removing an agent', fields: [] }),
      apply: async (tx, input) => {
        const target = await readRemoval(tx, input, deps, true);

        if (target.kind !== 'done') {
          return target;
        }

        const preview = await readRemovalPreview(tx, target.value.participant, deps.options);

        return done(preview);
      },
    }),
  };
}

type Refusal = z.infer<typeof refusal>;

function describeRefusal(refused: Refusal): string {
  return match(refused)
    .with({ kind: 'unknown-author' }, () => 'Use an active agent or a signed-in session.')
    .with({ kind: 'unknown-thread' }, () => 'Choose an existing thread.')
    .with({ kind: 'unknown-agent' }, () => 'Choose an available agent and pass its ID.')
    .with(
      { kind: 'already-participating' },
      () => 'This agent already takes part. Choose another agent.',
    )
    .with({ kind: 'unknown-share' }, () => 'Share only available messages from that thread.')
    .with(
      { kind: 'stale-membership' },
      () => 'Reload the participants and choose a current membership.',
    )
    .with({ kind: 'last-participant' }, () => 'Add another participant before removing this one.')
    .with({ kind: 'no-file' }, () => 'Leave out messages with attachments you cannot open.')
    .with({ kind: 'too-many-files' }, () => 'Leave out the message with too many attachments.')
    .exhaustive();
}

interface Target {
  readonly threadID?: string | undefined;
}

interface Addition extends Target {
  readonly agentID: string;
  readonly share?: readonly string[] | undefined;
}

function buildAdditionImpact(input: Addition) {
  return {
    changesData: true,
    undoable: false,
    destinations: [],
    widensAccess: true,
    uses: [
      ...buildThreadUses(input),
      ...(input.share ?? []).map((id) => ({ type: 'conversation.message', id }) as const),
    ],
  };
}

function buildThreadUses(input: Target) {
  return input.threadID === undefined
    ? []
    : [{ type: 'conversation.thread', id: input.threadID } as const];
}

function buildAdditionDescription(input: Addition) {
  return {
    sentence: 'Add an agent to the thread',
    fields: [
      { label: 'Agent', value: input.agentID },
      { label: 'What the agent sees', value: 'Future posts and the earlier messages you share' },
      ...(input.share ?? []).map((id) => ({ label: 'Earlier message', value: id })),
    ],
    approveLabel: 'Add agent',
  };
}

async function writeAddition(
  tx: ApplyTx<ChatScope, NoIntent>,
  input: Addition,
  deps: Dependencies,
  requiresUser: boolean,
) {
  const target = await readTarget(tx, input, deps, requiresUser);

  if (target.kind !== 'done') {
    return target;
  }

  const threadID = target.value.threadID;
  const audience = target.value.audience;

  if (audience.participants.some((participant) => participant.agentID === input.agentID)) {
    return refuse({ kind: 'already-participating' } as const);
  }

  const agent = await deps.options.resolveAgent(tx.wired, { agentID: input.agentID }, tx.action);

  if (agent?.agentID !== input.agentID) {
    return refuse({ kind: 'unknown-agent' } as const);
  }

  const messages = new Map<
    string,
    OrdinaryMessage & { words: NonNullable<OrdinaryMessage['words']> }
  >();

  for (const messageID of new Set(input.share)) {
    const [message] = await deps.readHistory(tx, { threadID, messageID });

    if (message === undefined || message.words === null) {
      return refuse({ kind: 'unknown-share', messageID } as const);
    }

    messages.set(message.messageID, { ...message, words: message.words });
  }

  const participant = await writeMembershipOpened(
    tx,
    { threadID, agentID: agent.agentID, model: null },
    deps.chat.open,
  );

  for (const message of [...messages.values()].toSorted((left, right) => left.seq - right.seq)) {
    const canonical = await tx.db
      .selectFrom('conversation_messages')
      .select('message_id')
      .where('message_id', '=', message.messageID)
      .executeTakeFirst();

    await tx.append({
      kind: ORDINARY_KINDS.messageShared,
      subject: { type: 'conversation.membership', id: participant.membershipID },
      clear: { messageID: message.messageID },
    });

    const delivery = await deps.deliver(tx.wired, {
      message,
      ...(canonical === undefined
        ? { reference: { type: 'threads.message', id: message.messageID } as const }
        : {}),
      recipients: [participant],
      action: tx.action,
      sourceInboxID: target.value.source.sourceInboxID ?? null,
      resetsWakeCount: false,
      wake: false,
    });

    if (delivery.kind !== 'accepted') {
      return refuse(delivery);
    }

    invariant(delivery.wokenInboxIDs.length === 0, 'sharing an earlier message does not wake');
  }

  return done({
    threadID,
    agentID: participant.agentID,
    membershipID: participant.membershipID,
    membershipVersion: audience.membershipVersion + 1,
  });
}

async function readTarget(
  tx: ApplyTx<ChatScope, NoIntent>,
  input: Target,
  deps: Dependencies,
  requiresUser: boolean,
) {
  const source = await readAuthor(tx, tx.action, deps.options);

  if (source === null || (requiresUser && source.author.kind !== 'user')) {
    return refuse({ kind: 'unknown-author' } as const);
  }

  const threadID = input.threadID ?? source.originThreadID;
  const audience = threadID === null ? null : await readAudience(tx, threadID);

  return threadID === null || audience === null
    ? refuse({ kind: 'unknown-thread' } as const)
    : done({ threadID, audience, source });
}

type Removal = z.infer<typeof removal>;

function buildRemovalImpact(input: Removal) {
  return {
    changesData: true,
    undoable: false,
    destinations: [],
    widensAccess: false,
    uses: [
      ...buildThreadUses(input),
      { type: 'conversation.membership', id: input.membershipID } as const,
    ],
  };
}

async function readRemovalDescription(
  tx: ReadTx<ChatScope>,
  input: Removal,
  options: OrdinaryOptions,
) {
  const participant = await tx.db
    .selectFrom('conversation_participants')
    .select([
      'membership_id as membershipID',
      'thread_id as threadID',
      'inbox_id as inboxID',
      'agent_id as agentID',
      'model',
    ])
    .where('membership_id', '=', input.membershipID)
    .where('left_seq', 'is', null)
    .executeTakeFirst();

  const sentence = 'Remove an agent from the thread';

  if (
    participant === undefined ||
    (input.threadID !== undefined && input.threadID !== participant.threadID)
  ) {
    return { sentence, fields: [], approveLabel: 'Remove agent' };
  }

  const preview = await readRemovalPreview(tx, participant, options);

  return {
    sentence,
    fields: [
      { label: 'Agent', value: participant.agentID },
      { label: 'Pending actions', value: String(preview.pendingActions) },
      ...preview.stoppedTriggers.map((trigger) => ({
        label: 'Trigger to stop',
        value: trigger.note ?? trigger.triggerID,
      })),
    ],
    approveLabel: 'Remove agent',
    basis: JSON.stringify(preview),
  };
}

async function readRemovalPreview(
  tx: ReadTx<ChatScope>,
  participant: Participant,
  options: OrdinaryOptions,
) {
  const counts = await tx.readOpenActionCounts('conversation.membership');
  const stopped = await options.readMembershipTriggers(tx.wired, participant);

  return {
    threadID: participant.threadID,
    membershipID: participant.membershipID,
    agentID: participant.agentID,
    pendingActions: counts.get(participant.membershipID) ?? 0,
    stoppedTriggers: toStoppedTriggers(stopped, participant.threadID),
  };
}

function toStoppedTriggers(stopped: readonly StoppedTrigger[], threadID: string) {
  return stoppedTriggers.parse(stopped.map((trigger) => ({ ...trigger, threadID })));
}

async function writeRemoval(
  tx: ApplyTx<ChatScope, NoIntent>,
  input: Removal,
  deps: Dependencies,
  requiresUser: boolean,
) {
  const target = await readRemoval(tx, input, deps, requiresUser);

  if (target.kind !== 'done') {
    return target;
  }

  const threadID = target.value.threadID;
  const participant = target.value.participant;
  const subject = { type: 'conversation.membership', id: participant.membershipID } as const;

  await tx.append({ kind: ORDINARY_KINDS.membershipClosed, subject, clear: { threadID } });
  await tx.stopCause(subject);

  const stopped = await deps.options.stopMembershipTriggers(tx.wired, participant);

  await deps.chat.stopTurn(tx.wired, participant.inboxID);

  return done({
    threadID,
    membershipID: participant.membershipID,
    membershipVersion: target.value.audience.membershipVersion + 1,
    joined: false as const,
    stoppedTriggers: toStoppedTriggers(stopped, threadID),
  });
}

async function readRemoval(
  tx: ApplyTx<ChatScope, NoIntent>,
  input: Removal,
  deps: Dependencies,
  requiresUser: boolean,
) {
  const target = await readTarget(tx, input, deps, requiresUser);

  if (target.kind !== 'done') {
    return target;
  }

  const threadID = target.value.threadID;
  const audience = target.value.audience;
  const participant = audience.participants.find((one) => one.membershipID === input.membershipID);

  if (participant === undefined) {
    return refuse({ kind: 'stale-membership' } as const);
  }

  const active = await readActiveParticipants(tx, threadID, deps.options.readAgentName);

  const [last, ...others] = active.length === 0 ? audience.participants : active;

  if (others.length === 0 && last?.membershipID === participant.membershipID) {
    return refuse({ kind: 'last-participant' } as const);
  }

  return done({ threadID, audience, participant });
}
