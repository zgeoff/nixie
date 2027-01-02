import { createInstallation } from '@heynixie/kernel';
import { openKeywordIndex, openNewStore } from '@heynixie/store-sqlite';
import { buildSmall } from './build-small.ts';
import { ROLES } from './constants.ts';
import type { SmallParts } from './start-small.ts';
import { listSmallSurfaces } from './surfaces/list-small-surfaces.ts';
import type { Refusal } from './types.ts';

// Creates the installation in a new data file, and closes it.
export async function installSmall(
  parts: SmallParts,
): Promise<{ readonly kind: 'installed' } | Refusal> {
  const opened = await openNewStore(parts.files, { log: parts.log });

  if (opened.kind === 'refused') {
    return opened;
  }

  const created = await createInstallation(opened.store, {
    keyRing: opened.keyRing,
    clock: parts.clock,
    ids: parts.ids,
    roles: ROLES,
    build: (actors) => ({
      plan: buildSmall(
        actors,
        {
          ...parts,
          mountedSecrets: new Set(opened.rootKeyTexts),
          checks: [],
          openKeywordIndex,
        },
        listSmallSurfaces,
      ).plan,
    }),
  });

  return created.kind === 'created' ? { kind: 'installed' } : created;
}
