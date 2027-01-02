import type { ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import type { ModelsScope } from '../types.ts';

const items = z.array(z.looseObject({ model: z.string() }));

interface Filter {
  connectionID?: string;
  purpose?: string;
}

export async function readCatalogues(tx: ReadTx<ModelsScope>, filter: Filter) {
  let query = tx.db
    .selectFrom('models_grants')
    .innerJoin(
      'models_connections',
      'models_connections.connection_id',
      'models_grants.connection_id',
    )
    .select([
      'models_connections.connection_id',
      'provider',
      'purpose',
      'stale',
      'catalogue_event_id',
    ]);

  if (filter.connectionID !== undefined) {
    query = query.where('models_connections.connection_id', '=', filter.connectionID);
  }

  if (filter.purpose !== undefined) {
    query = query.where('purpose', '=', filter.purpose);
  }

  const rows = await query.execute();

  const results = [];

  for (const row of rows) {
    const opened =
      row.catalogue_event_id === null ? null : await tx.readPayload(row.catalogue_event_id);

    const saved = opened?.kind === 'present' ? opened.payload['models'] : null;
    const models = typeof saved === 'string' ? items.parse(JSON.parse(saved)) : [];

    results.push({
      connectionID: row.connection_id,
      provider: row.provider,
      purpose: row.purpose,
      models,
      isStale: row.stale === 1,
      hasResult: row.catalogue_event_id !== null || row.stale === 1,
    });
  }

  return results;
}
