import { done, isBroughtAllowed, refuse } from '@heynixie/kernel';
import type { WriteTx } from '@heynixie/kernel';
import type { SendingAction } from '@heynixie/threads';
import { toExactOptional } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { z } from 'zod';
import type { ChatKit, ChatScope } from '../../chat/types.ts';
import { CONVERSATION_THREAD_ID } from '../../constants.ts';
import {
  ASSIGNMENT_SUBJECT,
  MEMBERSHIP_SUBJECT,
  THREAD_KINDS,
  THREAD_SUBJECT,
} from '../constants.ts';
import { readCaller } from '../read-caller.ts';
import { readThreadAccess } from '../read-thread-access.ts';
import { createInput } from '../schema/create-input.ts';
import type { CreateInput } from '../schema/create-input.ts';
import { createOutput } from '../schema/create-output.ts';
import { createRefusal } from '../schema/create-refusal.ts';
import type { CreateRefusal } from '../schema/create-refusal.ts';
import { useLimitsSchema } from '../schema/use-limits-schema.ts';
import { readMembershipID } from '../state/read-membership-id.ts';
import type { Caller, CallerInbox, ModelSetting, ThreadParts, ToolReach } from '../types.ts';
import { writeDeliveryLinked } from '../write-delivery-linked.ts';
import { writeInboxOpened } from '../write-inbox-opened.ts';
import { writePostDelivered } from '../write-post-delivered.ts';
import { writePublication } from '../write-publication.ts';
import { pickReturnOn } from './pick-return-on.ts';
import type { ReturnOn } from './pick-return-on.ts';

const DESCRIPTION = [
  'Opens a thread, sends it the first message and returns threadID, startMessageID and returnOn.',
  'Use it when {{ owner.name }} asks you to check something elsewhere. To ask a follow-up in a thread, use threads_send.',
].join(' ');

const REFUSALS = {
  unavailable: "You can't start a thread from here.",
  'unknown-agent': 'No agent has that ID. Leave agentID out to continue as yourself.',
  'unknown-model': 'No model you can use has that name.',
  'unknown-tool': 'A name in tools is no tool of yours.',
  conflicting:
    'Those choices conflict. A report takes no returnOn but none, and a blind review takes no tools.',
  'not-found': 'There is no thread with that ID to report to.',
  'no-file': 'The message holds a file you can no longer open.',
  'too-many-files': 'The message holds more files of one kind than a message takes.',
} as const;

export function buildThreadCreate(kit: ChatKit, parts: ThreadParts) {
  return kit.operation({
    description: DESCRIPTION,
    toolName: 'threads_create',
    input: createInput,
    output: createOutput,
    refusal: createRefusal,
    content: ['message'],
    describeRefusal: (refusal) => REFUSALS[refusal.kind],
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
    describe: (asked) => ({
      sentence: 'Start a thread',
      fields: [
        ...(asked.message.trim() === '' ? [] : [{ label: 'Message', value: asked.message }]),
        { label: 'Tools', value: renderTools(asked) },
      ],
      approveLabel: 'Start',
    }),
    apply: async (tx, asked) => {
      const caller = await readCaller(tx, parts.options, {
        actorID: tx.action.actor.id,
        cause: tx.action.cause,
      });

      const planned = await readCreatePlan(tx, parts, caller, asked);

      if (planned.kind === 'refused') {
        return refuse(planned.refusal);
      }

      const created = await writeThreadCreated(tx, parts, planned.plan, {
        asked,
        action: tx.action,
        askedSeq: tx.action.startedSeq,
      });

      return created.kind === 'refused' ? refuse(created.refusal) : done(created.value);
    },
  });
}

// The tools the start card lists. Left out, a check has what the work that asks has.
function renderTools(asked: CreateInput): string {
  const tools = asked.blind === true ? [] : asked.tools;

  if (tools === undefined) {
    return 'All that the assistant has here';
  }

  return tools.length === 0 ? 'None' : tools.join(', ');
}

interface CreatePlan {
  readonly agentID: string;

  // The agent's inbox that asked and its thread, or null for the user.
  readonly sender: { readonly inboxID: string; readonly threadID: string } | null;
  readonly returnOn: ReturnOn;
  readonly isBlind: boolean;
  readonly operations: readonly string[] | null;
  readonly onlyUses: ToolReach['onlyUses'];
  readonly model: ModelSetting | null;
}

type Planned =
  | { readonly kind: 'planned'; readonly plan: CreatePlan }
  | { readonly kind: 'refused'; readonly refusal: CreateRefusal };

async function readCreatePlan(
  tx: WriteTx<ChatScope>,
  parts: ThreadParts,
  caller: Caller,
  asked: CreateInput,
): Promise<Planned> {
  const agentID = await parts.options.readAgentID(tx.wired);

  const mayStart = caller.kind === 'user' || (caller.kind === 'inbox' && !caller.inbox.isBlind);

  if (!mayStart || agentID === null) {
    return buildRefused('unavailable');
  }

  if (asked.agentID !== undefined && asked.agentID !== agentID) {
    return buildRefused('unknown-agent');
  }

  const returnOn = pickReturnOn(asked, caller.kind === 'inbox');

  if (returnOn === null) {
    return buildRefused('conflicting');
  }

  if (asked.report !== undefined) {
    const access = await readThreadAccess(tx, caller, asked.report.threadID);

    if (!access.isWritable) {
      return buildRefused('not-found');
    }
  }

  const model = asked.model ?? null;

  if (model !== null) {
    const isKnown = await parts.options.checkModel?.(tx.wired, model);

    if (isKnown !== true) {
      return buildRefused('unknown-model');
    }
  }

  const isBlind = asked.blind === true;
  const tools = asked.tools;

  if (isBlind && tools !== undefined && tools.length > 0) {
    return buildRefused('conflicting');
  }

  const sender = caller.kind === 'inbox' ? caller.inbox : null;
  const held = sender === null ? null : await readHeld(tx, parts, sender);
  const none: readonly string[] = [];

  // A check started from narrowed work is narrowed as far, and keeps that on its own inbox.
  const inherited = held?.isNarrowed === true ? held.operations : null;
  let operations: readonly string[] | null = isBlind || tools?.length === 0 ? none : inherited;
  let onlyUses: ToolReach['onlyUses'] = operations === none ? [] : (held?.onlyUses ?? []);

  if (!isBlind && tools !== undefined && tools.length > 0) {
    const found = await parts.options.findToolOperations?.(tx.wired, tools);

    if (found === undefined || found === null) {
      return buildRefused('unknown-tool');
    }

    // The runner refuses a wider run in words that name its thread, so this refuses first.
    if (held !== null && !isEachHeld(held, found)) {
      return buildRefused('unknown-tool');
    }

    operations = found.operations;
    onlyUses = [...onlyUses, ...found.onlyUses];
  }

  return {
    kind: 'planned',
    plan: { agentID, sender, returnOn, isBlind, operations, onlyUses, model },
  };
}

type Refused = Exclude<CreateRefusal, { readonly fileID: string }>['kind'];

function buildRefused(kind: Refused): Planned {
  return { kind: 'refused', refusal: { kind } };
}

interface Held extends ToolReach {
  // The work was given less than its thread's kind may do.
  readonly isNarrowed: boolean;
}

const storedOperations = z.array(z.string());

// What the asking work may hand on. A run lets go of its limits as it ends, and a script that the
// work started can still ask later, so the limits kept on the inbox hold beside the thread's.
async function readHeld(
  tx: WriteTx<ChatScope>,
  parts: ThreadParts,
  sender: CallerInbox,
): Promise<Held> {
  const allowed = await parts.chat.readAllowed(tx.wired, sender.inboxID);

  const operations = allowed?.operations ?? [];
  const kept = sender.row?.operations ?? null;
  const keptUses = useLimitsSchema.parse(JSON.parse(sender.row?.only_uses ?? '[]'));
  const onlyUses = [...(allowed?.onlyUses ?? []), ...keptUses];

  if (kept === null) {
    return { operations, onlyUses, isNarrowed: false };
  }

  const limit = storedOperations.parse(JSON.parse(kept));

  return {
    operations: limit.filter((name) => operations.includes(name)),
    onlyUses,
    isNarrowed: true,
  };
}

// Whether the asking work may use every one of the tools itself.
function isEachHeld(held: Held, reach: ToolReach): boolean {
  const brought = reach.onlyUses.flatMap((limit) =>
    limit.in.map((name) => ({
      name,
      feature: name.split('.', 1)[0] ?? name,
      broughtBy: limit.type,
    })),
  );

  return (
    reach.operations.every((name) => held.operations.includes(name)) &&
    brought.every((tool) => isBroughtAllowed(held.onlyUses, tool))
  );
}

interface Creating {
  readonly asked: CreateInput;
  readonly action: SendingAction;

  // Where the log stood as the start was asked for, however long its card then waited.
  readonly askedSeq: number;
}

type Created =
  | {
      readonly kind: 'created';
      readonly value: {
        readonly threadID: string;
        readonly startMessageID: string;
        readonly returnOn: ReturnOn;
      };
    }
  | { readonly kind: 'refused'; readonly refusal: CreateRefusal };

async function writeThreadCreated(
  tx: WriteTx<ChatScope>,
  parts: ThreadParts,
  plan: CreatePlan,
  creating: Creating,
): Promise<Created> {
  const sender = plan.sender?.inboxID ?? null;
  const threadID = tx.newSubject(THREAD_SUBJECT).id;

  await tx.append({
    kind: THREAD_KINDS.opened,
    subject: { type: THREAD_SUBJECT, id: threadID },
    clear: {
      creatorInboxID: sender,
      originMessageID:
        sender === null
          ? null
          : await readAskingMessageID(tx, parts, { inboxID: sender, askedSeq: creating.askedSeq }),
    },
  });

  const membership = tx.newSubject(MEMBERSHIP_SUBJECT);

  await tx.append({
    kind: THREAD_KINDS.memberAdded,
    subject: membership,
    clear: { threadID, agentID: plan.agentID },
  });

  if (plan.model !== null) {
    await tx.append({
      kind: THREAD_KINDS.modelChosen,
      subject: membership,
      clear: { model: toExactOptional(plan.model) },
    });
  }

  const inbox = await writeInboxOpened(tx, parts, {
    threadID,
    membershipID: membership.id,
    kind: 'check',
    continuesInboxID: null,
    returnInboxID: plan.returnOn === 'none' ? null : sender,
    returnWake: plan.returnOn === 'wake',
    reportThreadID: creating.asked.report?.threadID ?? null,
    isBlind: plan.isBlind,
    operations: plan.operations,
    onlyUses: plan.onlyUses,
    startedBy: sender,
  });

  const delivered = await writePostDelivered(tx, parts, {
    inboxID: inbox.inboxID,
    threadID,
    action: creating.action,
    sender: plan.sender,
    words: creating.asked,
  });

  if (delivered.kind === 'no-file' || delivered.kind === 'too-many-files') {
    return { kind: 'refused', refusal: delivered };
  }

  invariant(delivered.kind === 'accepted', 'a new inbox takes its first message');

  const messageID = delivered.messageID;
  const creator = sender === null ? null : await readMembershipID(tx, sender);

  await writePublication(tx, {
    threadID,
    messageID,
    inboxID: inbox.inboxID,
    senderInboxID: sender,
    assignmentID: inbox.assignmentID,
    turnID: null,
    audience: 'members',
    readerIDs: creator === null ? [membership.id] : [membership.id, creator],
  });

  await writeDeliveryLinked(tx, {
    threadID,
    messageID,
    inboxID: inbox.inboxID,
    copyMessageID: messageID,
    senderKey: creating.action.id,
  });

  await tx.append({
    kind: THREAD_KINDS.inboxChanged,
    subject: { type: ASSIGNMENT_SUBJECT, id: inbox.assignmentID },
    clear: { startMessageID: messageID },
  });

  return {
    kind: 'created',
    value: { threadID, startMessageID: messageID, returnOn: plan.returnOn },
  };
}

interface Asking {
  readonly inboxID: string;
  readonly askedSeq: number;
}

// The user's newest message that the asking agent held as it asked, which its thread's status link
// sits beside. One sent while a card waited is about something else.
async function readAskingMessageID(
  tx: WriteTx<ChatScope>,
  parts: ThreadParts,
  asking: Asking,
): Promise<string | null> {
  const inboxID = asking.inboxID;
  const query = { isNewest: true, isFromUser: true, toSeq: asking.askedSeq, limit: 1 } as const;

  const [message] = await match(inboxID)
    .with(CONVERSATION_THREAD_ID, () => parts.main.readMessages(tx.wired, query))
    .otherwise(() => parts.chat.readRecord(tx.wired, inboxID, query));

  return message?.id ?? null;
}
