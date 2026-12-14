import { makeLogger } from '@heynixie/logger';
import { readProjectCodec } from '@heynixie/projects';
import { z } from 'zod';
import type { WidgetLog, WidgetRow, WidgetTables } from '../types';

export async function readWidget(log: WidgetLog, reference: string) {
  const widgets = log.writer.db
    .$extendTables<WidgetTables>()
    .selectFrom('device_widgets')
    .selectAll();

  const byID = await widgets.where('widget_id', '=', reference).executeTakeFirst();

  if (byID) {
    return readNamed(log, byID);
  }

  const rows = await widgets.execute();

  for (const row of rows) {
    const named = await readNamed(log, row);

    if (named?.name === reference) {
      return named;
    }
  }

  return null;
}

async function readNamed(log: WidgetLog, row: WidgetRow) {
  const codec = await readProjectCodec(log, 'widgets', row.widget_id);

  if (!codec) {
    makeLogger()(
      'widget.project_unavailable',
      { widget: row.widget_id, reason: 'missing_key' },
      'warn',
    );

    return null;
  }

  const raw = await codec.open('name', row.name);

  return { row, codec, name: z.string().parse(raw) };
}
