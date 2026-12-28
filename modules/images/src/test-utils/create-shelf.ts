import { files } from '@heynixie/files';
import type { StagedFile } from '@heynixie/files';
import { defineFeature } from '@heynixie/kernel';

// The parcel names the origin of a listed picture. The picture outlives the parcel.
export function createShelf() {
  const kit = defineFeature<object>()({
    name: 'shelf',
    subjects: { parcel: { shortIDPrefix: 'par', forget: 'plain' } },
    migrations: [],
    uses: { files: files.use() },
  });

  const feature = kit.feature({
    operations: {},
    projections: [
      kit.projection({
        name: 'parcels',
        version: 1,
        kinds: ['shelf.got'],
        reset: () => Promise.resolve(),
        apply: () => Promise.resolve(),
        forget: () => Promise.resolve(),
      }),
    ],
  });

  return {
    feature,
    files: kit.uses.files,
    save: kit.port(async (tx, staged: StagedFile) => {
      const parcel = tx.newSubject('shelf.parcel');

      await tx.append({ kind: 'shelf.got', subject: parcel });

      const saved = await kit.uses.files.save(tx.wired, staged, { madeWith: parcel });

      return { fileID: saved.id, parcel };
    }),
  };
}
