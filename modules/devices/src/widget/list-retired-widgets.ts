import { readWidgetForget } from './read-widget-forget';
import type { WidgetLog, WidgetTables } from './types';

export async function listRetiredWidgets(log: WidgetLog) {
  const widgets = await log.writer.db
    .$extendTables<WidgetTables>()
    .selectFrom('device_widgets')
    .select('widget_id')
    .where('retired', '=', 1)
    .orderBy('widget_id')
    .execute();

  const retired = [];

  for (const widget of widgets) {
    const preview = await readWidgetForget(log, widget.widget_id);

    if (preview) {
      retired.push(preview);
    }
  }

  return retired;
}
