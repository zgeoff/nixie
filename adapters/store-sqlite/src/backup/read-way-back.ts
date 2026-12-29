import { isOneOf } from '@zgeoff/std';
import { openSqliteStore } from '../open-sqlite-store.ts';
import { formatShellWord } from './format-shell-word.ts';
import { probeUpgradeCopy } from './probe-upgrade-copy.ts';
import { readMarkedCopy } from './read-marked-copy.ts';

export interface RefusedStart {
  readonly dataPath: string;
  readonly reason: string;
}

// What to do after a start that this release's reading of the store refused, or null when the
// refusal has nothing to do with the release. Call it once the refused start has closed the store.
export async function readWayBack(refused: RefusedStart): Promise<string | null> {
  if (!isOneOf(refused.reason, ['projection', 'migrate', 'newer-store', 'no-room'])) {
    return null;
  }

  const opened = await openSqliteStore(refused.dataPath, { log: () => {} });

  if (opened.kind !== 'opened') {
    return null;
  }

  try {
    const lineID = await opened.store.readLineID();
    const copy = await readMarkedCopy(refused.dataPath, lineID);
    const ledger = await opened.store.readMigrations([]);

    if (copy !== null && ledger.ran > copy.ran) {
      if (!probeUpgradeCopy(copy.folder)) {
        return 'The store was upgraded before this. The marked upgrade copy could not be verified. Restore a complete backup taken before the upgrade.';
      }

      return `The store was upgraded before this. To go back, run nixie restore --from ${formatShellWord(copy.folder)} --yes with this release. Before starting the old release, save complete copies of the schema folders outside the store directory. The old server can remove their keys.`;
    }

    return refused.reason === 'newer-store'
      ? 'Nothing in the store was changed. Start the release that wrote it, or a later one.'
      : 'Nothing in the store was changed. Before starting the old release, save complete copies of the schema folders outside the store directory. The old server can remove their keys.';
  } finally {
    await opened.store.close();
  }
}
