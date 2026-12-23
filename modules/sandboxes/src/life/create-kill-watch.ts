import type { Clock } from '@heynixie/kernel';
import type { Guest } from '@heynixie/sandbox';
import { KILL_READ_LIMIT_MS } from '../constants.ts';
import { waitWithin } from './wait-within.ts';

// The processes of one sandbox that ran out of memory.
export interface GuestKills {
  readonly sandboxID: string;

  // <owner>.<name>, such as press.run.
  readonly kind: string;

  // How many since the last read.
  readonly kills: number;
}

interface WatchedSandbox {
  readonly id: string;
  readonly kind: string;
  readonly guest: Pick<Guest, 'readMemoryKills'>;
  readonly isNew: boolean;
}

export interface KillWatch {
  // Counts from now on. A new sandbox starts at none, and an older one at what its guest says.
  readonly watch: (sandbox: WatchedSandbox) => void;

  // Reads the count a last time before the sandbox sleeps or goes, and reports a rise. It waits at
  // most 2 seconds, and never throws.
  readonly readRise: (sandboxID: string) => Promise<void>;

  // Stops asking a sandbox that sleeps, because a read could wake it.
  readonly rest: (sandboxID: string) => void;
  readonly drop: (sandboxID: string) => void;
}

interface Watched {
  readonly kind: string;

  // Null while the sandbox sleeps.
  guest: WatchedSandbox['guest'] | null;

  // Null while no count is known, so no rise can be told.
  last: Promise<number | null>;
}

export function createKillWatch(clock: Clock, onKill: (kills: GuestKills) => void): KillWatch {
  const watched = new Map<string, Watched>();

  return {
    watch: (sandbox) => {
      const known = watched.get(sandbox.id);

      watched.set(sandbox.id, {
        kind: sandbox.kind,
        guest: sandbox.guest,
        last: known?.last ?? (sandbox.isNew ? Promise.resolve(0) : readKills(clock, sandbox.guest)),
      });
    },
    readRise: async (sandboxID) => {
      const sandbox = watched.get(sandboxID);
      const guest = sandbox?.guest ?? null;

      if (sandbox === undefined || guest === null) {
        return;
      }

      // One read at a time, or two would both tell of one kill.
      const before = sandbox.last;

      const readNext = async (): Promise<number | null> => {
        const last = await before;
        const now = await readKills(clock, guest);

        if (last !== null && now !== null && now > last) {
          onKill({ sandboxID, kind: sandbox.kind, kills: now - last });
        }

        return now ?? last;
      };

      sandbox.last = readNext();

      await sandbox.last;
    },
    rest: (sandboxID) => {
      const sandbox = watched.get(sandboxID);

      if (sandbox !== undefined) {
        sandbox.guest = null;
      }
    },
    drop: (sandboxID) => {
      watched.delete(sandboxID);
    },
  };
}

async function readKills(
  clock: Clock,
  guest: Pick<Guest, 'readMemoryKills'>,
): Promise<number | null> {
  const ended = new AbortController();

  try {
    const read = await waitWithin(guest.readMemoryKills(ended.signal), {
      clock,
      limitMs: KILL_READ_LIMIT_MS,
    });

    return read.kind === 'count' ? read.kills : null;
  } catch {
    return null;
  } finally {
    ended.abort();
  }
}
