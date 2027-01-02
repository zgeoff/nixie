import type { ComputerOptions } from '@heynixie/computer';
import type { Actor, Policy, WiredReadPort } from '@heynixie/kernel';
import { THREAD_SUBJECT_TYPE } from '@heynixie/threads';

const READ = 'computer.browser-read';

// Whether the rules deny the assistant a read of a site that is open already. It is judged as the
// assistant's own read, because an act of the user meets no rule, such as the one that hands the
// computer back.
export function makeSiteDeniedRead(
  policy: Policy,
  readWorker: WiredReadPort<[threadID: string], Actor | null>,
): ComputerOptions['isSiteDenied'] {
  return async (wired, site) => {
    const worker = await readWorker(wired, site.threadID);

    if (worker === null) {
      return true;
    }

    const ruling = await policy(wired, {
      check: { kind: 'reach', work: READ },
      actor: worker,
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
