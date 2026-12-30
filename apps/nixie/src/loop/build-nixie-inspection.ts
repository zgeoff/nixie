import type { AgentService, ReplyReference } from '@heynixie/agent';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { OrdinaryMessage, createConversation } from '@heynixie/conversation';
import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import { isUseAllowed } from '@heynixie/kernel';
import type { ActionOrigin, Policy, SubjectRef, WiredRead } from '@heynixie/kernel';
import type { ModelInspection } from '@heynixie/models';
import type { RecordedMessage, ThreadsService } from '@heynixie/threads';
import type { buildNixieAgents } from '../agents/build-nixie-agents.ts';
import { readAgentsInstalled } from '../agents/read-agents-installed.ts';
import { NIXIE_VERSION } from '../nixie-version.ts';
import type { Actors } from '../start/types.ts';

interface InspectionOptions {
  readonly actors: Actors;
  readonly requests: AgentService['requestInspector'];
  readonly readOrdinary: () => ReturnType<typeof createConversation>['ordinary'];
  readonly registry: ReturnType<typeof buildNixieAgents>;
  readonly readRecordedMessage: ThreadsService['readRecordedMessage'];
  readonly readCause: ThreadsService['readCause'];
  readonly policy: Policy;
  readonly requestCopyPolicy: Policy;
  readonly nowMs: () => number;
}

interface InspectionRead {
  readonly uses: readonly SubjectRef[];
  readonly input: Record<string, string>;
  readonly authorizeAs?: readonly string[];
  readonly policy?: Policy;
}

const INSPECT_REFERENCES = ['models.inspect-reply-reference', 'models.inspect-request-reference'];

export function buildNixieInspection(options: InspectionOptions): ModelInspection {
  const isOwner = (caller: ActionOrigin) => caller.actor.id === options.actors.owner.id;

  const judgeRead = async (
    wired: WiredRead,
    caller: ActionOrigin,
    operation: `${string}.${string}`,
    read: InspectionRead,
  ) => {
    const uses = read.uses;
    const input = read.input;
    const authorizeAs = read.authorizeAs ?? [operation];

    if (!authorizeAs.some((name) => caller.mayUse(name, uses))) {
      return 'deny';
    }

    const ruling = await (read.policy ?? options.policy)(wired, {
      actor: caller.actor,
      cause: caller.cause,
      check: { kind: 'new' },
      operation,
      input,
      inputDigest: '',
      contentArgs: null,
      effects: [operation],
      impact: {
        changesData: false,
        undoable: false,
        destinations: [],
        contacts: [],
        widensAccess: false,
        uses,
      },
      presence: null,
      atMs: options.nowMs(),
    });

    return ruling.kind;
  };

  const mayReadMessage = async (
    wired: WiredRead,
    caller: ActionOrigin,
    message: OrdinaryMessage,
  ) => {
    const threadID = message.threadID;
    const messageID = message.messageID;

    const uses = [
      { type: 'conversation.thread' as const, id: threadID },
      { type: 'conversation.message' as const, id: messageID },
    ];

    return isOwner(caller)
      ? caller.mayUse('conversation.read-thread', uses)
      : (await judgeRead(wired, caller, 'conversation.history', {
          uses,
          input: { threadID, messageID },
        })) === 'allow';
  };

  const readTurn = async (
    wired: WiredRead,
    caller: ActionOrigin,
    inboxID: string,
    kind: 'inspection' | 'download' = 'inspection',
  ) => {
    const ordinary = options.readOrdinary();

    const member = await ordinary?.readParticipation(wired, inboxID, 'historical');

    const participant = member ?? null;

    if (participant === null && inboxID !== CONVERSATION_THREAD_ID) {
      if (kind !== 'download' || !isOwner(caller) || !canReadOwnerTurn(caller, inboxID)) {
        return null;
      }

      const [, openedFor] = await options.readCause(wired, inboxID);

      return openedFor?.type === 'tasks.task'
        ? { actorID: options.actors.assistant.id, agentID: null }
        : null;
    }

    const threadID = participant?.threadID ?? inboxID;

    const mayRead = isOwner(caller)
      ? canReadOwnerTurn(caller, inboxID)
      : (await judgeRead(wired, caller, 'conversation.history', {
          uses: [
            { type: 'conversation.thread', id: threadID },
            { type: 'threads.thread', id: inboxID },
          ],
          input: { threadID },
        })) === 'allow';

    if (!mayRead) {
      return null;
    }

    if (participant === null) {
      return { actorID: options.actors.assistant.id, agentID: null };
    }

    const agent = await options.registry.readAgent(wired, participant.agentID);

    return agent.kind === 'missing'
      ? null
      : { actorID: agent.identity.actor.id, agentID: participant.agentID };
  };

  const mayReadRecordedMessage = async (
    wired: WiredRead,
    caller: ActionOrigin,
    message: RecordedMessage,
  ) => {
    const ordinary = options.readOrdinary();

    const member = await ordinary?.readParticipation(wired, message.threadID, 'historical');

    const subject = { type: 'threads.message', id: message.id };

    if (member === null || member === undefined) {
      if (message.threadID !== CONVERSATION_THREAD_ID) {
        return false;
      }

      if (isOwner(caller)) {
        return caller.mayUse('conversation.read', [subject]);
      }
    }

    const threadID = member?.threadID ?? CONVERSATION_THREAD_ID;
    const uses = [{ type: 'conversation.thread', id: threadID }, subject];

    return isOwner(caller)
      ? caller.mayUse('conversation.read-thread', uses)
      : (await judgeRead(wired, caller, 'conversation.history', {
          uses,
          input: { threadID, messageID: message.id },
        })) === 'allow';
  };

  return {
    requests: options.requests,
    messageSubjectType: 'conversation.message',
    version: NIXIE_VERSION,
    resolveReply: async (wired, caller, messageID) => {
      const ordinary = options.readOrdinary();

      const message = await ordinary?.readInspectionMessage(wired, messageID);

      if (message === null || message === undefined) {
        const recorded = await options.readRecordedMessage(wired, messageID);

        if (
          recorded?.state !== 'present' ||
          !(await mayReadRecordedMessage(wired, caller, recorded))
        ) {
          return null;
        }

        const report = pickLegacyReportReply(recorded);

        const reply =
          report === null ? recorded : await options.readRecordedMessage(wired, report.messageID);

        if (
          reply?.state !== 'present' ||
          reply.type !== 'threads.text' ||
          reply.from.kind !== 'thread' ||
          reply.from.threadID !== reply.threadID ||
          (report !== null &&
            (report.inboxID !== reply.threadID ||
              !(await mayReadRecordedMessage(wired, caller, reply)))) ||
          (await readTurn(wired, caller, reply.threadID)) === null
        ) {
          return null;
        }

        return {
          inboxID: reply.threadID,
          reference: { kind: 'message', messageID: reply.id },
          ...(reply.sender === 'tasks' ? { replyAuthorName: options.actors.assistant.label } : {}),
        };
      }

      if (message.words === null || message.author.kind !== 'agent' || message.turnID !== null) {
        return null;
      }

      const agentID = message.author.agentID;

      if (!(await mayReadMessage(wired, caller, message))) {
        return null;
      }

      const reference = pickReplyReference(message);

      if (reference === null) {
        return null;
      }

      const inboxID = message.sourceInboxID ?? null;

      const historical =
        inboxID === null
          ? await ordinary?.readParticipants(wired, message.threadID, 'historical')
          : [];

      const candidateInboxes =
        inboxID === null
          ? (historical ?? [])
              .filter((member) => member.agentID === agentID)
              .map((member) => member.inboxID)
          : [inboxID];

      const matches = await Promise.all(
        candidateInboxes.map(async (candidate) => {
          const member = await ordinary?.readParticipation(wired, candidate, 'historical');

          if (member?.agentID !== agentID || (await readTurn(wired, caller, candidate)) === null) {
            return null;
          }

          const request = await options.requests.readReply(wired, candidate, reference);

          return request === null ? null : { inboxID: candidate, reference };
        }),
      );

      const found = matches.filter((match) => match !== null);
      const selected = found.length === 1 ? found[0] : undefined;
      const replyAuthorName = message.replyAuthor?.name;

      if (selected === undefined) {
        return null;
      }

      return replyAuthorName === null || replyAuthorName === undefined
        ? selected
        : { ...selected, replyAuthorName };
    },
    readTurnAgent: async (wired, caller, origin, selection) => {
      const turn = await readTurn(wired, caller, origin.inboxID, selection.kind);

      if (turn === null) {
        return null;
      }

      if (selection.kind === 'download') {
        return { name: options.actors.assistant.label };
      }

      const reply =
        selection.replyID === null
          ? null
          : await options.readOrdinary()?.readInspectionMessage(wired, selection.replyID);

      if (
        reply?.author.kind === 'agent' &&
        reply.author.agentID === turn.agentID &&
        reply.sourceInboxID === origin.inboxID &&
        reply.sourceMessageID === selection.replyID &&
        typeof reply.replyAuthor?.name === 'string'
      ) {
        const mayRead = await mayReadMessage(wired, caller, reply);

        if (mayRead) {
          return { name: reply.replyAuthor.name };
        }
      }

      const recordedName = await options.requests.readAgentName(wired, origin);

      return { name: recordedName ?? options.actors.assistant.label };
    },
    readLaterPeerMessages: async (wired, caller, origin, startedSeq) => {
      const ordinary = options.readOrdinary();

      const member = await ordinary?.readParticipation(wired, origin.inboxID, 'historical');

      if (ordinary === undefined || member === null || member === undefined) {
        return null;
      }

      const threadID = member.threadID;

      const messageIDs = await ordinary.readLaterPeerMessages(wired, member, startedSeq);

      const visible = await Promise.all(
        messageIDs.map(async (messageID) => {
          const subject = { type: 'conversation.message', id: messageID } as const;

          const allowed = isOwner(caller)
            ? caller.mayUse('conversation.read-thread', [subject])
            : (await judgeRead(wired, caller, 'conversation.history', {
                uses: [subject],
                input: { threadID, messageID },
              })) === 'allow';

          return allowed ? [messageID] : [];
        }),
      );

      return { threadID, messageIDs: visible.flat() };
    },
    mayReadRequest: async (wired, caller, origin, kind) => {
      if (!isOwner(caller) && readAgentsInstalled(wired)) {
        const worker = await options.registry.readByActor(wired, caller.actor.id);

        if (worker.kind !== 'active') {
          return false;
        }
      }

      const read = {
        uses: [{ type: 'models.copy', id: origin.requestID }],
        input: { requestID: origin.requestID },
      };

      if (caller.mayUse('models.read-copy', read.uses)) {
        return (await judgeRead(wired, caller, 'models.read-copy', read)) !== 'deny';
      }

      // A protected reference can use the copy's rule without granting the separate export tool.
      return (
        kind === 'inspection' &&
        (await judgeRead(wired, caller, 'models.read-copy', {
          ...read,
          authorizeAs: INSPECT_REFERENCES,
          policy: options.requestCopyPolicy,
        })) !== 'deny'
      );
    },
    mayDeliverReference: async (wired, caller, operation, selected) => {
      const input =
        selected.messageID === undefined
          ? {
              requestID: selected.requestID,
              ...(selected.turnID === undefined ? {} : { turnID: selected.turnID }),
            }
          : { messageID: selected.messageID };

      return (
        (await judgeRead(wired, caller, operation, {
          uses: [{ type: 'models.copy', id: selected.requestID }],
          input,
        })) !== 'deny'
      );
    },
    mayInspectSources: async (wired, caller, origin, sources) => {
      const turn = await readTurn(wired, caller, origin.inboxID);

      if (turn === null) {
        return false;
      }

      for (const source of sources) {
        const subjects = [
          ...(source.subject === null ? [] : [source.subject]),
          ...(source.sourceRefs ?? []),
          ...source.fileIDs.map((id) => ({ type: FILE_SUBJECT_TYPE, id })),
        ];

        for (const subject of subjects) {
          if (!isUseAllowed(caller.onlyUses, subject)) {
            return false;
          }

          const operation = pickSourceOperation(subject, turn.actorID === caller.actor.id);

          if (isOwner(caller) && operation === 'conversation.history') {
            continue;
          }

          if (
            (await judgeRead(wired, caller, operation, {
              uses: [subject],
              input: { id: subject.id },
            })) !== 'allow'
          ) {
            return false;
          }
        }

        for (const item of source.shownItems ?? []) {
          const access = pickContextAccess(item);

          if (
            access !== null &&
            (await judgeRead(wired, caller, access.operation, {
              uses: access.uses,
              input: {},
            })) !== 'allow'
          ) {
            return false;
          }
        }
      }

      return true;
    },
  };
}

function canReadOwnerTurn(caller: ActionOrigin, inboxID: string): boolean {
  return caller.mayUse('agent.turns', [{ type: 'threads.thread', id: inboxID }]);
}

function pickLegacyReportReply(message: RecordedMessage) {
  const value = message.value;

  return message.type === 'tasks.report' &&
    message.from.kind === 'thread' &&
    typeof value === 'object' &&
    value !== null &&
    'replyMessageID' in value &&
    typeof value.replyMessageID === 'string'
    ? { inboxID: message.from.threadID, messageID: value.replyMessageID }
    : null;
}

function pickReplyReference(message: OrdinaryMessage): ReplyReference | null {
  if (message.sourceMessageID !== null) {
    return { kind: 'message', messageID: message.sourceMessageID };
  }

  const actionID = message.sourceActionID;

  return actionID === null || actionID === undefined ? null : { kind: 'action', actionID };
}

function pickSourceOperation(subject: SubjectRef, isOwnTurn: boolean) {
  if (subject.type === FILE_SUBJECT_TYPE) {
    return 'files.open';
  }

  if (subject.type === 'kernel.action') {
    return isOwnTurn ? 'agent.read-results' : 'kernel.result';
  }

  if (subject.type === 'conversation.message') {
    return 'conversation.history';
  }

  return 'kernel.activity';
}

function pickContextAccess(item: string) {
  const matched = /^(?<namespace>[^:]+):(?<id>.+)@[0-9]+$/u.exec(item);
  const namespace = matched?.groups?.['namespace'];
  const id = matched?.groups?.['id'];

  if (id === undefined) {
    return null;
  }

  if (namespace === 'memory') {
    return { operation: 'memory.recall', uses: [{ type: 'memory.item', id }] } as const;
  }

  if (namespace === 'skills' || namespace === 'skills-catalog') {
    return {
      operation: 'skills.read',
      uses: namespace === 'skills' ? [{ type: 'skills.skill', id }] : [],
    } as const;
  }

  return null;
}
