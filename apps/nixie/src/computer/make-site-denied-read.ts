import type { ComputerOptions } from '@heynixie/computer';
import type { createConversation } from '@heynixie/conversation';
import type { Actor, Policy } from '@heynixie/kernel';
import { THREAD_SUBJECT_TYPE } from '@heynixie/threads';
import { match } from 'ts-pattern';
import { readInboxWorker } from '../agents/read-inbox-worker.ts';
import type { ReadCallParent } from '../types.ts';

const READ = 'computer.browser-read';

type Ordinary = NonNullable<ReturnType<typeof createConversation>['ordinary']>;

interface ToldAgentReads {
  readonly readCallParent: ReadCallParent;
  readonly registry: Parameters<typeof readInboxWorker>[3]['registry'];
  readonly ordinary: Pick<Ordinary, 'readParticipation'> | null | undefined;
}

// Whether the rules deny the agent of the thread a read of a site that is open already. It is judged
// as that agent's own read, because an act of the user meets no rule, such as the one that hands the
// computer back. A thread with no agent of its own is judged as the assistant's.
export function makeSiteDeniedRead(
  policy: Policy,
  assistant: Actor,
  reads: ToldAgentReads,
): ComputerOptions['isSiteDenied'] {
  return async (wired, site) => {
    // A call's own thread holds no agent, so its inbox on the thread it came from names the agent.
    const call = await reads.readCallParent(wired, site.threadID);

    const worker = await readInboxWorker(wired, call?.agentInboxID ?? site.threadID, [], {
      registry: reads.registry,
      originalActorID: assistant.id,
      ...(reads.ordinary ? { readParticipation: reads.ordinary.readParticipation } : {}),
    });

    const actor = match(worker)
      .with({ kind: 'active' }, (active) => ({ id: active.actorID, label: assistant.label }))
      .with({ kind: 'unmanaged' }, () => assistant)
      .with({ kind: 'held' }, { kind: 'stopped' }, () => null)
      .exhaustive();

    // No agent may read in that thread now, so nothing of the site goes there.
    if (actor === null) {
      return true;
    }

    const ruling = await policy(wired, {
      check: { kind: 'reach', work: READ },
      actor,
      operation: READ,
      input: {},
      inputDigest: '',
      contentArgs: null,
      impact: {
        changesData: false,
        undoable: true,
        destinations: [{ kind: 'host', id: site.host }],
        contacts: [],
        widensAccess: false,
      },
      effects: [READ],
      cause: [{ type: THREAD_SUBJECT_TYPE, id: site.threadID }],
      presence: null,
      atMs: site.atMs,
    });

    return ruling.kind === 'deny';
  };
}
