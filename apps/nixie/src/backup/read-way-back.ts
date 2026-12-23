import type { openSqliteStore } from '@heynixie/store-sqlite';
import { isOneOf } from '@zgeoff/std';
import { formatShellWord } from './format-shell-word.ts';
import { readMarkedCopy } from './read-marked-copy.ts';

export interface RefusedStart {
  readonly dataPath: string;
  readonly reason: string;
}

// What to do after a start that this release's reading of the store refused, or null when the
// refusal has nothing to do with the release. Call it once the refused start has closed the store.
export async function readWayBack(
  refused: RefusedStart,
  openStore: typeof openSqliteStore,
): Promise<string | null> {
  if (!isOneOf(refused.reason, ['projection', 'migrate', 'newer-store'])) {
    return null;
  }

  const opened = await openStore(refused.dataPath, { onCommitHookError: () => {} });

  if (opened.kind !== 'opened') {
    return null;
  }

  try {
    const lineID = await opened.store.readLineID();
    const copy = await readMarkedCopy(refused.dataPath, lineID);
    const ledger = await opened.store.readMigrations([]);

    if (copy !== null && ledger.ran > copy.ran) {
      return `The store was upgraded before this. To go back, run nixie restore --from ${formatShellWord(copy.folder)} --yes with this release, then start the release you had.`;
    }

    return refused.reason === 'newer-store'
      ? 'Nothing in the store was changed. Start the release that wrote it, or a later one.'
      : 'Nothing in the store was changed. Start the release you had.';
  } finally {
    await opened.store.close();
  }
}
