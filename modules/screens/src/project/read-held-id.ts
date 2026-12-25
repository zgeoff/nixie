import type { PrepareContext } from '@heynixie/kernel';
import type { ScreensScope } from '../types.ts';

// The file of the widget that holds these bytes already, in any of its revisions, or null.
export async function readHeldID(
  context: PrepareContext<ScreensScope>,
  widgetID: string | null,
  digest: string,
): Promise<string | null> {
  if (widgetID === null) {
    return null;
  }

  const row = await context.read((tx) =>
    tx.db
      .selectFrom('screens_widget_files')
      .select('file_id')
      .where('widget_id', '=', widgetID)
      .where('digest', '=', digest)
      .executeTakeFirst(),
  );

  return row?.file_id ?? null;
}
