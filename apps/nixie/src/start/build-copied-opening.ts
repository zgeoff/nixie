import { openEventLog } from '@heynixie/events';
import type { KeyRing } from '@heynixie/kernel';
import type { Store } from '@heynixie/storage';
import { createUpgradeCopy, readStoreNames, writeExportFile } from '@heynixie/store-sqlite';
import { makeLogFileWriter } from '../export/make-log-file-writer.ts';
import type { LogFilePlaces } from '../export/make-log-file-writer.ts';
import type { NixieHostDeps, NixieOpening } from './open-nixie-host.ts';

// What opens the installation in a start. An upgrade copies the store beside the data file first,
// and a good start takes the keys out of every copy, so a forget from then on reaches it. The export of
// the log reads through a second log on the same store, because the host's own is closed to features.
export function buildCopiedOpening(
  store: Store,
  keyRing: KeyRing,
  places: LogFilePlaces,
  deps: Pick<NixieHostDeps, 'clock' | 'ids'>,
): NixieOpening {
  const upgrade = createUpgradeCopy(store, {
    dataPath: places.dataPath,
    clock: deps.clock,
    ids: deps.ids,
  });

  return {
    keyRing,
    beforeUpgrade: upgrade.before,
    endUpgrade: upgrade.end,
    logExport: {
      source: {
        store,
        log: openEventLog({ keyRing, ids: deps.ids, projections: [], inMemory: [] }),
      },
      writeFile: makeLogFileWriter(places, { writeFile: writeExportFile, readStoreNames }),
    },
  };
}
