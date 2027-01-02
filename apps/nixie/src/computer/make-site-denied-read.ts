import type { ComputerOptions } from '@heynixie/computer';
import type { createConversation } from '@heynixie/conversation';
import type { Actor, Policy, SubjectRef } from '@heynixie/kernel';
import type { ThreadWorker, ThreadsService } from '@heynixie/threads';
import { match } from 'ts-pattern';
import { readInboxWorker } from '../agents/read-inbox-worker.ts';
import type { ReadCallParent } from '../types.ts';

const READ = 'computer.browser-read';

type Ordinary = NonNullable<ReturnType<typeof createConversation>['ordinary']>;

interface ToldAgentReads {
  readonly readCallParent: ReadCallParent;
  readonly readCause: ThreadsService['readCause'];
  readonly registry: Parameters<typeof readInboxWorker>[3]['registry'];
  readonly ordinary: Pick<Ordinary, 'readParticipation'> | null | undefined;
}

// Whether the rules deny the told thread's agent a read of a site that is open already. It is judged
// as that agent's own read, with the cause of its steps, because an act of the user meets no rule.
// A thread with no agent of its own is judged as the assistant's.
export function makeSiteDeniedRead(
  policy: Policy,
  assistant: Actor,
  reads: ToldAgentReads,
): ComputerOptions['isSiteDenied'] {
  return async (wired, site) => {
    // A call's own thread holds no agent, so its inbox on the thread it came from names the agent.
    const call = await reads.readCallParent(wired, site.threadID);
    const cause = await reads.readCause(wired, site.threadID);

    // A script's thread names the thread that started it, whose agent it runs as.
    const inboxID = call?.agentInboxID ?? site.threadID;
    const workerCause = call === null ? cause : [];

    const worker = await readInboxWorker(wired, inboxID, workerCause, {
      registry: reads.registry,
      originalActorID: assistant.id,
      ...(reads.ordinary ? { readParticipation: reads.ordinary.readParticipation } : {}),
    });

    const judged = match(worker)
      .with({ kind: 'active' }, (active) => ({
        actor: { id: active.actorID, label: assistant.label },
        cause: collectStepCause(active, cause),
      }))
      .with({ kind: 'unmanaged' }, () => ({ actor: assistant, cause }))
      .with({ kind: 'held' }, { kind: 'stopped' }, () => null)
      .exhaustive();

    // No agent may read in that thread now, so nothing of the site goes there.
    if (judged === null) {
      return true;
    }

    const ruling = await policy(wired, {
      check: { kind: 'reach', work: READ },
      actor: judged.actor,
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
      cause: judged.cause,
      presence: null,
      atMs: site.atMs,
    });

    return ruling.kind === 'deny';
  };
}

// The cause that a step of the agent's thread has, where the thread's own cause can name the agent's
// membership already.
function collectStepCause(
  active: Extract<ThreadWorker, { readonly kind: 'active' }>,
  cause: readonly SubjectRef[],
): readonly SubjectRef[] {
  const binding = [active.membership, active.subject].filter((subject) => subject !== undefined);

  const added = binding.filter(
    (subject) => !cause.some((other) => other.type === subject.type && other.id === subject.id),
  );

  return [...added, ...cause, active.grant];
}
