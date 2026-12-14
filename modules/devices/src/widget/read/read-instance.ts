import { makeLogger } from '@heynixie/logger';
import { readProjectCodec } from '@heynixie/projects';
import { instanceSchema } from '../schema/manifest-schema';
import type { InstanceRow, WidgetLog, WidgetTables } from '../types';

export async function readInstance(log: WidgetLog, reference: string) {
  const instances = log.writer.db
    .$extendTables<WidgetTables>()
    .selectFrom('widget_instances')
    .selectAll();

  const byID = await instances.where('instance_id', '=', reference).executeTakeFirst();

  if (byID) {
    return readNamedInstance(log, byID);
  }

  const rows = await instances.execute();

  for (const row of rows) {
    const named = await readNamedInstance(log, row);

    if (named?.state.name === reference) {
      return named;
    }
  }

  return null;
}

export async function readNamedInstance(log: WidgetLog, row: InstanceRow) {
  const codec = await readProjectCodec(log, 'widgets', row.widget_id);

  if (!codec) {
    makeLogger()(
      'widget.instance_unavailable',
      { instance: row.instance_id, reason: 'missing_key' },
      'warn',
    );

    return null;
  }

  const raw = await codec.open(row.instance_id, row.state);

  return { row, codec, state: instanceSchema.parse(raw) };
}
