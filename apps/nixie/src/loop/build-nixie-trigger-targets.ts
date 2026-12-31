import { AGENT_SUBJECT_TYPE } from '@heynixie/agents';
import { isCallThreadID } from '@heynixie/calls';
import type { createOrdinaryThreads } from '@heynixie/conversation';
import { isUseAllowed } from '@heynixie/kernel';
import type { SubjectRef, WiredRead } from '@heynixie/kernel';
import type { AskedTarget, ResolvedTarget, TriggerTargets } from '@heynixie/threads';
import type { buildNixieAgents } from '../agents/build-nixie-agents.ts';
import { readInboxWorker } from '../agents/read-inbox-worker.ts';
import { CONVERSATION_FEATURE } from '../start/constants.ts';

export interface TriggerNeeds {
  readonly ownerName: string;
  readonly originalActorID: string;

  // Whether an actor is the user, at a client or at a command on nixie's own machine.
  readonly isUser: (actorID: string) => boolean;
  readonly readRegistry: () => ReturnType<typeof buildNixieAgents>;

  // The operations in a kind's column of the capabilities table.
  readonly listColumn: (kind: string) => readonly string[];
}

type Ordinary = ReturnType<typeof createOrdinaryThreads>;

export function buildNixieTriggerTargets(
  userID: string,
  readOrdinary: () => Ordinary,
  needs: TriggerNeeds,
  mainThreadID: string,
): TriggerTargets {
  const parts = { readOrdinary, needs, mainThreadID };

  return {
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
          originalActorID: needs.originalActorID,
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
      if (actorID === userID || needs.isUser(actorID)) {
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
  readonly mainThreadID: string;
}

async function resolveTarget(
  wired: WiredRead,
  parts: Parts,
  asked: AskedTarget,
): Promise<ResolvedTarget> {
  const place = await readCallerPlace(wired, parts, asked);

  if (asked.isForAsker) {
    return resolveAskerTarget(wired, parts, asked, place);
  }

  const threadID =
    asked.threadID ?? (place?.kind === 'call' ? parts.mainThreadID : place?.participant.threadID);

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
  }

  return inboxIDs.some((inboxID) => isCallThreadID(inboxID)) ? ({ kind: 'call' } as const) : null;
}

function isThreadSubject(subject: SubjectRef): boolean {
  return subject.type === 'threads.thread';
}

async function resolveAskerTarget(
  wired: WiredRead,
  parts: Parts,
  asked: AskedTarget,
  place: Awaited<ReturnType<typeof readCallerPlace>>,
): Promise<ResolvedTarget> {
  if (place?.kind === 'participant') {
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

  if (place === null) {
    return { kind: 'found', target: { kind: 'inbox', inboxID: asked.callerID ?? '' } };
  }

  const actor = await parts.needs.readRegistry().readByActor(wired, asked.actorID);
  const present = await readPresentAgents(wired, parts, parts.mainThreadID);

  const agent =
    actor.kind === 'missing'
      ? undefined
      : present.find((one) => one.agentID === actor.identity.agentID);

  return {
    kind: 'found',
    target:
      agent === undefined
        ? { kind: 'thread', threadID: parts.mainThreadID }
        : {
            kind: 'agent',
            threadID: parts.mainThreadID,
            agentID: agent.agentID,
            inboxID: agent.inboxID,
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
