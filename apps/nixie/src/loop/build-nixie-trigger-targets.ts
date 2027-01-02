import { AGENT_SUBJECT_TYPE } from '@heynixie/agents';
import type { createOrdinaryThreads } from '@heynixie/conversation';
import { isUseAllowed } from '@heynixie/kernel';
import type { SubjectRef, WiredRead } from '@heynixie/kernel';
import type { AskedTarget, ResolvedTarget, TriggerTargets } from '@heynixie/threads';
import type { buildNixieAgents } from '../agents/build-nixie-agents.ts';
import { readInboxWorker } from '../agents/read-inbox-worker.ts';
import { CONVERSATION_FEATURE } from '../start/constants.ts';
import type { ReadCallParent } from '../types.ts';

export interface TriggerNeeds {
  readonly ownerName: string;

  // Whether an actor is the user, at a client or at a command on nixie's own machine.
  readonly isUser: (actorID: string) => boolean;
  readonly readRegistry: () => ReturnType<typeof buildNixieAgents>;

  // The operations in a kind's column of the capabilities table.
  readonly listColumn: (kind: string) => readonly string[];
  readonly readCallParent: ReadCallParent;
}

type Ordinary = ReturnType<typeof createOrdinaryThreads>;

export function buildNixieTriggerTargets(
  readOrdinary: () => Ordinary,
  needs: TriggerNeeds,
): TriggerTargets {
  const parts = { readOrdinary, needs };

  return {
    readStepGrant: (id) => needs.readRegistry().directory.findGrant(id)?.subject ?? null,
    threadSubjectType: 'conversation.thread',
    agentSubjectType: AGENT_SUBJECT_TYPE,
    resolveTarget: (wired, asked) => resolveTarget(wired, parts, asked),
    readHearers: async (wired, query) => {
      const inboxIDs = await readOrdinary().readActiveInboxIDs(wired, query.threadID);

      if (query.needs === undefined) {
        return inboxIDs;
      }

      // Threads of the conversation all hold its column.
      if (!needs.listColumn(CONVERSATION_FEATURE).includes(query.needs)) {
        return [];
      }

      const hearers: string[] = [];

      for (const inboxID of inboxIDs) {
        const worker = await readInboxWorker(wired, inboxID, [], {
          registry: needs.readRegistry(),
          readCallParent: needs.readCallParent,
          readParticipation: (...args) => readOrdinary().readParticipation(...args),
        });

        if (
          worker.kind === 'active' &&
          (worker.operations === undefined || worker.operations.includes(query.needs)) &&
          query.uses.every((used) => isUseAllowed(worker.onlyUses ?? [], used))
        ) {
          hearers.push(inboxID);
        }
      }

      return hearers;
    },
    writeNote: (wired, note) => readOrdinary().writeTriggerNote(wired, note),
    readInboxPlace: async (wired, inboxID) => {
      const participant = await readOrdinary().readParticipation(wired, inboxID, 'historical');

      return participant === null
        ? null
        : { threadID: participant.threadID, agentID: participant.agentID };
    },
    readSetterName: async (wired, actorID) => {
      if (needs.isUser(actorID)) {
        return needs.ownerName;
      }

      const agent = await needs.readRegistry().readByActor(wired, actorID);

      return agent.kind === 'missing' ? 'the assistant' : agent.identity.actor.label;
    },
  };
}

interface Parts {
  readonly readOrdinary: () => Ordinary;
  readonly needs: TriggerNeeds;
}

async function resolveTarget(
  wired: WiredRead,
  parts: Parts,
  asked: AskedTarget,
): Promise<ResolvedTarget> {
  const place = await readCallerPlace(wired, parts, asked);

  // A call that names neither a thread nor an agent wakes the agent on it. To wake everyone, it
  // names the thread.
  const isCallsOwn =
    asked.isForAsker || (asked.threadID === undefined && asked.agentID === undefined);

  if (place?.kind === 'call' && isCallsOwn) {
    return resolveCallTarget(wired, parts, place);
  }

  if (asked.isForAsker) {
    return resolveAskerTarget(asked, place);
  }

  const threadID =
    asked.threadID ?? (place?.kind === 'call' ? place.threadID : place?.participant.threadID);

  if (threadID === undefined) {
    return asked.callerID === null || asked.agentID !== undefined
      ? {
          kind: 'refused',
          path: 'threadID',
          reason: 'You are in no thread here, so name the thread with its ID from threads_list.',
        }
      : { kind: 'found', target: { kind: 'inbox', inboxID: asked.callerID } };
  }

  if (!(await parts.readOrdinary().readHasThread(wired, threadID))) {
    return {
      kind: 'refused',
      path: 'threadID',
      reason: 'The thread is unavailable. Choose a thread from threads_list.',
    };
  }

  if (asked.agentID === undefined) {
    return { kind: 'found', target: { kind: 'thread', threadID } };
  }

  const present = await readPresentAgents(wired, parts, threadID);

  const agent = present.find((one) => one.agentID === asked.agentID);

  if (agent === undefined) {
    const names = present.map((one) => `${one.name} (${one.agentID})`).join(', ');

    return {
      kind: 'refused',
      path: 'agentID',
      reason:
        names === ''
          ? 'That agent is not in this thread, and no agent is. Leave agentID out.'
          : `That agent is not in this thread. The agents there are ${names}.`,
    };
  }

  return {
    kind: 'found',
    target: { kind: 'agent', threadID, agentID: agent.agentID, inboxID: agent.inboxID },
  };
}

async function readCallerPlace(wired: WiredRead, parts: Parts, asked: AskedTarget) {
  const inboxIDs = [
    ...(asked.callerID === null ? [] : [asked.callerID]),
    ...asked.cause
      .filter((subject) => isThreadSubject(subject))
      .map((subject) => subject.id)
      .toReversed(),
  ];

  for (const inboxID of inboxIDs) {
    const participant = await parts.readOrdinary().readParticipation(wired, inboxID, 'historical');

    if (participant !== null) {
      return { kind: 'participant', participant } as const;
    }

    const call = await parts.needs.readCallParent(wired, inboxID);

    if (call !== null) {
      return { kind: 'call', ...call } as const;
    }
  }

  return null;
}

function isThreadSubject(subject: SubjectRef): boolean {
  return subject.type === 'threads.thread';
}

// The agent on the call. Once it has left the thread of the call, nothing is set, because waking the
// whole thread would wake agents that the call never asked for.
async function resolveCallTarget(
  wired: WiredRead,
  parts: Parts,
  call: Awaited<ReturnType<ReadCallParent>> & object,
): Promise<ResolvedTarget> {
  const participant = await parts.readOrdinary().readParticipation(wired, call.agentInboxID);

  return participant === null
    ? {
        kind: 'refused',
        path: 'threadID',
        reason: `The agent on this call has left its thread. To wake every agent there, pass threadID ${call.threadID}.`,
      }
    : {
        kind: 'found',
        target: {
          kind: 'agent',
          threadID: participant.threadID,
          agentID: participant.agentID,
          inboxID: participant.inboxID,
        },
      };
}

function resolveAskerTarget(
  asked: AskedTarget,
  place: Awaited<ReturnType<typeof readCallerPlace>>,
): ResolvedTarget {
  if (place?.kind !== 'participant') {
    return { kind: 'found', target: { kind: 'inbox', inboxID: asked.callerID ?? '' } };
  }

  const participant = place.participant;

  return {
    kind: 'found',
    target: {
      kind: 'agent',
      threadID: participant.threadID,
      agentID: participant.agentID,
      inboxID: participant.inboxID,
    },
  };
}

async function readPresentAgents(wired: WiredRead, parts: Parts, threadID: string) {
  const participants = await parts.readOrdinary().readParticipants(wired, threadID);

  const present: { agentID: string; inboxID: string; name: string }[] = [];

  for (const participant of participants) {
    const agent = await parts.needs.readRegistry().readAgent(wired, participant.agentID);

    if (agent.kind === 'active') {
      present.push({
        agentID: participant.agentID,
        inboxID: participant.inboxID,
        name: agent.profile.name,
      });
    }
  }

  return present;
}
