import { parseStored } from '@heynixie/kernel';
import type { Projection } from '@heynixie/kernel';
import { PACKAGE_KIND } from '../constants.ts';
import { packageClear } from '../events/constants.ts';
import type { ScreensTables } from '../types.ts';

export const packagesProjection: Projection<ScreensTables> = {
  name: 'packages',
  version: 1,
  kinds: [PACKAGE_KIND],
  reset: async (db) => {
    await db.deleteFrom('screens_packages').execute();
  },
  apply: async (db, event) => {
    const clear = parseStored(event.kind, packageClear, event.clear);

    await db
      .insertInto('screens_packages')
      .values({
        package_id: event.subject.id,
        event_id: event.eventID,
        digest: clear.digest,
        file_id: clear.fileID,
        bytes: clear.bytes,
        paths: JSON.stringify(clear.paths),
      })
      .execute();
  },
  forget: async (db, event) => {
    await db.deleteFrom('screens_packages').where('package_id', '=', event.subject.id).execute();
  },
};
