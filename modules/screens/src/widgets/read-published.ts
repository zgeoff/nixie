import type { ScreensRead } from '../types.ts';
import type { WidgetBody } from './constants.ts';
import type { WidgetVersions } from './create-widget-versions.ts';
import { readRevision } from './read-revision.ts';

export type Published =
  | { readonly kind: 'published'; readonly revision: number; readonly body: WidgetBody }
  | {
      readonly kind: 'refused';
      readonly refusal: { readonly kind: 'missing' | 'retired' | 'not-published' };
    };

// The revision of a widget that screens show.
export async function readPublished(
  tx: ScreensRead,
  versions: Pick<WidgetVersions, 'read' | 'subjectType'>,
  widgetID: string,
): Promise<Published> {
  const row = await tx.db
    .selectFrom('screens_widgets')
    .select('revision')
    .where('widget_id', '=', widgetID)
    .executeTakeFirst();

  const found = await readRevision(tx, versions, widgetID, row?.revision);

  if (found === null) {
    return { kind: 'refused', refusal: { kind: 'missing' } };
  }

  if (row === undefined) {
    return { kind: 'refused', refusal: { kind: 'not-published' } };
  }

  return found.isRetired
    ? { kind: 'refused', refusal: { kind: 'retired' } }
    : { kind: 'published', revision: found.revision, body: found.body };
}
