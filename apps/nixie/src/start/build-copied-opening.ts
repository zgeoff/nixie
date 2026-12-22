import { openEventLog } from '@heynixie/events';
import type { KeyRing } from '@heynixie/kernel';
import type { Store } from '@heynixie/storage';
import { COPY_FILES, writeExportFile, writeStoreCopy } from '@heynixie/store-sqlite';
import { removeUpgradeKeys } from '../backup/remove-upgrade-keys.ts';
import { writeUpgradeCopy } from '../backup/write-upgrade-copy.ts';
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
  const dataPath = places.dataPath;

  return {
    keyRing,
    beforeUpgrade: () =>
      writeUpgradeCopy(store, {
        dataPath,
        clock: deps.clock,
        ids: deps.ids,
        writeCopy: writeStoreCopy,
        apartFile: COPY_FILES.apart,
      }),
    endUpgrade: () => {
      removeUpgradeKeys(dataPath, COPY_FILES.apart);

      return Promise.resolve();
    },
    logExport: {
      source: {
        store,
        log: openEventLog({ keyRing, ids: deps.ids, projections: [], inMemory: [] }),
      },
      writeFile: makeLogFileWriter(places, writeExportFile),
    },
  };
}
