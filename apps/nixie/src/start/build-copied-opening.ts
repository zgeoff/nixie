import { openEventLog } from '@heynixie/events';
import { createUpgradeCopy, makeExportFileWriter } from '@heynixie/store-sqlite';
import type { ExportPlaces } from '@heynixie/store-sqlite';
import type { NixieHostDeps, NixieOpening } from './open-nixie-host.ts';
import type { HeldStore } from './types.ts';

// What opens the installation in a start. An upgrade copies the store beside the data file first,
// and a good start takes the keys out of every copy, so a forget from then on reaches it. The export of
// the log reads through a second log on the same store, because the host's own is closed to features.
export function buildCopiedOpening(
  held: HeldStore,
  places: ExportPlaces,
  deps: Pick<NixieHostDeps, 'clock' | 'ids' | 'log'>,
): NixieOpening {
  const upgrade = createUpgradeCopy(held.store, {
    dataPath: places.dataPath,
    clock: deps.clock,
    ids: deps.ids,
    log: deps.log,
  });

  return {
    keyRing: held.keyRing,
    rootKeyTexts: held.rootKeyTexts,
    beforeUpgrade: upgrade.before,
    endUpgrade: upgrade.end,
    logExport: {
      source: {
        store: held.store,
        log: openEventLog({ keyRing: held.keyRing, ids: deps.ids, projections: [], inMemory: [] }),
      },
      writeFile: makeExportFileWriter(places),
    },
  };
}
