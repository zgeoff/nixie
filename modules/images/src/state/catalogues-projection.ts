import type { Projection } from '@heynixie/kernel';
import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { IMAGE_KINDS } from '../constants.ts';
import type { ImagesTables } from '../types.ts';

const entry = z.object({ provider: z.string(), models: z.string().optional() });

export const CATALOGUES_PROJECTION: Projection<ImagesTables> = {
  name: 'catalogues',
  version: 1,
  kinds: [IMAGE_KINDS.catalogue, IMAGE_KINDS.connected, IMAGE_KINDS.disconnected],
  reset: async (db) => {
    await db.deleteFrom('images_catalogues').execute();
  },
  apply: async (db, event) => {
    const row = parseStored(event.kind, entry, event.clear);

    if (event.kind === IMAGE_KINDS.connected) {
      const values = { models: null, connected_event: event.eventID };

      await db
        .insertInto('images_catalogues')
        .values({ provider: row.provider, ...values })
        .onConflict((conflict) => conflict.column('provider').doUpdateSet(values))
        .execute();

      return;
    }

    if (row.models === undefined) {
      await db.deleteFrom('images_catalogues').where('provider', '=', row.provider).execute();

      return;
    }

    const models = row.models;

    await db
      .insertInto('images_catalogues')
      .values({ provider: row.provider, models, connected_event: null })
      .onConflict((conflict) => conflict.column('provider').doUpdateSet({ models }))
      .execute();
  },
  forget: () => Promise.resolve(),
};
