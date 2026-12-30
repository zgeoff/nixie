import { AGENT_SUBJECT_TYPE } from '@heynixie/agents';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { createConversation } from '@heynixie/conversation';
import { threads } from '@heynixie/threads';
import type { ThreadsOptions } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import type { buildNixieAgents } from '../agents/build-nixie-agents.ts';
import { readInboxWorker } from '../agents/read-inbox-worker.ts';
import { CONTEXT_CALLER, WAKE_SETTINGS } from '../start/constants.ts';
import type { Actors, NixieParts } from '../start/types.ts';
import type { NixieReach } from './build-nixie-assistant.ts';

type Ordinary = NonNullable<ReturnType<typeof createConversation>['ordinary']>;

interface ThreadWiring extends Required<
  Pick<ThreadsOptions, 'giveFiles' | 'scrubText' | 'wordRecent'>
> {
  readonly actors: Actors;
  readonly parts: Pick<NixieParts, 'homeZone' | 'wakes'>;
  readonly reach: NixieReach;
  readonly readWakeLimit: ThreadsOptions['wakeLimit']['times'];
  readonly readOrdinary: () => Ordinary | undefined;
  readonly readRegistry: () => ReturnType<typeof buildNixieAgents>;
  readonly recordedMessageTypes: NonNullable<ThreadsOptions['recordedMessageTypes']>;
  readonly triggerTargets: NonNullable<ThreadsOptions['triggerTargets']>;
  readonly prepare?: NonNullable<ThreadsOptions['prepare']>;
}

export function buildNixieThreads(wiring: ThreadWiring) {
  const ordinary = () => {
    const bound = wiring.readOrdinary();

    invariant(bound !== undefined, 'the standard distribution installs ordinary threads');

    return bound;
  };

  const readRecord = () => ordinary().recordLookup;

  const readParticipation: Ordinary['readParticipation'] = (...args) =>
    ordinary().readParticipation(...args);

  const threading = threads.create({
    actorID: wiring.actors.assistant.id,
    userID: wiring.actors.owner.id,
    recordedMessageTypes: wiring.recordedMessageTypes,
    triggerTargets: wiring.triggerTargets,
    ...(wiring.prepare === undefined ? {} : { prepare: wiring.prepare }),
    operationsFor: (kind) => [
      ...wiring.reach.forKind(kind),
      ...wiring.reach.forKind(CONTEXT_CALLER),
    ],
    isKindNamed: wiring.reach.isKindNamed,
    wakeLimit: { times: wiring.readWakeLimit, tells: CONVERSATION_THREAD_ID },
    waits: {
      windowMs: wiring.parts.wakes?.windowMs ?? WAKE_SETTINGS.windowMs,
      recentMs: 10 * 60_000,
      recentCount: 20,
    },
    isRecordSearchable: true,
    recordLookup: {
      participant: {
        field: 'agentID',
        subjectType: AGENT_SUBJECT_TYPE,
        filterDescription:
          'Limits a read to threads this agent takes part in. Pass query, about or threadID with agentID. Leave it out to read regardless of who takes part.',
      },
      threadType: 'conversation.thread',
      messageType: 'conversation.message',
      search: {
        encodeQuery: (text) => readRecord().search.encodeQuery(text),
        readHits: (request) => readRecord().search.readHits(request),
      },
      readThread: (wired, inboxID) => readRecord().readThread(wired, inboxID),
      readPlaces: (wired, query) => readRecord().readPlaces(wired, query),
      readTexts: (wired, messageIDs) => readRecord().readTexts(wired, messageIDs),
    },
    resolveWorker: (wired, inboxID, cause) =>
      readInboxWorker(wired, inboxID, cause, {
        registry: wiring.readRegistry(),
        originalActorID: wiring.actors.assistant.id,
        readParticipation,
      }),
    scrubText: wiring.scrubText,
    giveFiles: wiring.giveFiles,
    wordRecent: wiring.wordRecent,
    homeZone: wiring.parts.homeZone,
  });

  return { threading, readParticipation };
}
