import { P, match } from 'ts-pattern';
import { instancePayload } from '../events/constants.ts';
import type { InstanceWords } from '../events/constants.ts';
import type { ScreensRead } from '../types.ts';
import { readWords } from './read-words.ts';

export interface InstanceRow extends InstanceWords {
  readonly instanceID: string;
  readonly widgetID: string;
  readonly isRetired: boolean;

  // Changes when its name or its inputs do.
  readonly eventID: string;
}

export type InstanceFilter =
  | { readonly instanceIDs: readonly string[] }
  | { readonly widgetID: string }
  | 'all';

// The instances that the filter names. One whose words were forgotten is left out.
export async function readInstanceRows(
  tx: ScreensRead,
  filter: InstanceFilter,
): Promise<readonly InstanceRow[]> {
  const query = tx.db.selectFrom('screens_instances').selectAll().orderBy('instance_id');

  const rows = await match(filter)
    .with('all', () => query)
    .with({ widgetID: P.string }, (one) => query.where('widget_id', '=', one.widgetID))
    .with({ instanceIDs: P.any }, (some) => query.where('instance_id', 'in', some.instanceIDs))
    .exhaustive()
    .execute();

  const instances: InstanceRow[] = [];

  for (const row of rows) {
    const words = await readWords(tx, instancePayload, row.event_id);

    if (words !== null) {
      instances.push({
        ...words,
        instanceID: row.instance_id,
        widgetID: row.widget_id,
        isRetired: row.is_retired === 1,
        eventID: row.event_id,
      });
    }
  }

  return instances;
}
