import { openEventLog } from '@heynixie/events';
import { makeExportFileWriter } from '@heynixie/store-sqlite';
import type { ExportPlaces } from '@heynixie/store-sqlite';
import type { NixieHostDeps, NixieOpening } from './open-nixie-host.ts';
import type { HeldStore } from './types.ts';

// What opens the installation in a start. The export of the log reads through a second log on the
// same store, because the host's own is closed to features.
export function buildStoreOpening(
  held: HeldStore,
  places: ExportPlaces,
  deps: Pick<NixieHostDeps, 'clock' | 'ids'>,
): NixieOpening {
  return {
    keyRing: held.keyRing,
    rootKeyTexts: held.rootKeyTexts,
    logExport: {
      source: {
        store: held.store,
        log: openEventLog({ keyRing: held.keyRing, ids: deps.ids, projections: [], inMemory: [] }),
      },
      writeFile: makeExportFileWriter(places),
    },
  };
}
