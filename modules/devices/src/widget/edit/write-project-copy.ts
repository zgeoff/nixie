import type { WriteTransaction } from '@heynixie/log/records';
import { ToolResultRefusedError } from '@heynixie/tools/definition';
import type { WidgetTables } from '../types';

export async function writeProjectCopy(tx: WriteTransaction, widget: string, sequence: number) {
  const db = tx.$extendTables<WidgetTables>();

  const found = await db
    .selectFrom('device_widgets')
    .select('widget_id')
    .where('widget_id', '=', widget)
    .executeTakeFirst();

  if (!found) {
    throw new ToolResultRefusedError('The widget was forgotten.');
  }

  await db
    .insertInto('project_copies')
    .values({ project_id: widget, sequence })
    .onConflict((builder) => builder.doNothing())
    .execute();
}
