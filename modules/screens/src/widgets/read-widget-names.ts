import type { ScreensRead } from '../types.ts';
import type { WidgetVersions } from './create-widget-versions.ts';

export interface WidgetName {
  readonly widgetID: string;
  readonly name: string;
}

// The name of each widget in use. A name lives in its widget's sealed body, so this opens each one.
export async function readWidgetNames(
  tx: ScreensRead,
  versions: Pick<WidgetVersions, 'list' | 'readMany'>,
): Promise<readonly WidgetName[]> {
  const heads = await versions.list(tx);

  const read = await versions.readMany(
    tx,
    heads.map((head) => head.item),
  );

  return read.flatMap((entry) =>
    entry.kind === 'found' ? [{ widgetID: entry.item.item.id, name: entry.item.body.name }] : [],
  );
}
