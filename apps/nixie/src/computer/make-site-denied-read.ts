import type { ComputerOptions } from '@heynixie/computer';
import type { Policy, SubjectRef } from '@heynixie/kernel';
import type { ThreadsService } from '@heynixie/threads';
import { readInboxWorker } from '../agents/read-inbox-worker.ts';

const READ = 'computer.browser-read';

type ToldAgentReads = Parameters<typeof readInboxWorker>[3] & Pick<ThreadsService, 'readCause'>;

export function makeSiteDeniedRead(
  policy: Policy,
  reads: ToldAgentReads,
): ComputerOptions['isSiteDenied'] {
  return async (wired, site) => {
    const cause = await reads.readCause(wired, site.threadID);

    if (cause.length === 0) {
      return true;
    }

    const worker = await readInboxWorker(wired, site.threadID, cause, reads);

    if (worker.kind !== 'active') {
      return true;
    }

    const ruling = await policy(wired, {
      check: { kind: 'reach', work: READ },
      actor: { id: worker.actorID, label: worker.label },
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
      cause: collectStepCause(worker, cause),
      presence: null,
      atMs: site.atMs,
    });

    return ruling.kind === 'deny';
  };
}

type ActiveWorker = Extract<Awaited<ReturnType<typeof readInboxWorker>>, { kind: 'active' }>;

function collectStepCause(
  worker: ActiveWorker,
  cause: readonly SubjectRef[],
): readonly SubjectRef[] {
  const binding = [worker.membership, worker.subject].filter((subject) => subject !== undefined);

  const added = binding.filter(
    (subject) => !cause.some((other) => other.type === subject.type && other.id === subject.id),
  );

  return [...added, ...cause, worker.grant];
}
