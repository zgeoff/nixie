import { readWidgetReferences } from '../layout/read-widget-references';
import { readInstance } from './read/read-instance';
import { readWidget } from './read/read-widget';
import type { WidgetLog, WidgetTables } from './types';

export async function readWidgetForget(log: WidgetLog, widget: string) {
  const held = await readWidget(log, widget);

  if (!held || held.row.retired !== 1 || held.row.widget_id !== widget) {
    return null;
  }

  const rows = await log.writer.db
    .$extendTables<WidgetTables>()
    .selectFrom('widget_instances')
    .select(['instance_id', 'retired'])
    .where('widget_id', '=', widget)
    .orderBy('instance_id')
    .execute();

  const instances: { instance: string; name: string }[] = [];

  for (const row of rows) {
    const references = await readWidgetReferences(
      log.writer.db,
      row.instance_id,
      log.writer.clock.now(),
    );

    if (row.retired !== 1 || references.length > 0) {
      return null;
    }

    const instance = await readInstance(log, row.instance_id);

    if (!instance) {
      return null;
    }

    instances.push({ instance: row.instance_id, name: instance.state.name });
  }

  return { widget, name: held.name, instances };
}
