import type { ScreensRead } from '../types.ts';
import type { WidgetBody } from './constants.ts';
import type { WidgetVersions } from './create-widget-versions.ts';

export interface Revision {
  readonly widgetID: string;
  readonly revision: number;
  readonly isRetired: boolean;
  readonly body: WidgetBody;
}

// One revision of a widget, or its newest one, or null for a widget that is gone.
export async function readRevision(
  tx: ScreensRead,
  versions: Pick<WidgetVersions, 'read' | 'subjectType'>,
  widgetID: string,
  revision?: number,
): Promise<Revision | null> {
  const item = { type: versions.subjectType, id: widgetID };

  const read = await versions.read(tx, item, revision);

  return read.kind === 'found'
    ? {
        widgetID,
        revision: read.item.version,
        isRetired: read.item.state === 'retired',
        body: read.item.body,
      }
    : null;
}
