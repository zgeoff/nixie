import { manifestPath } from '../widget/read/read-draft';
import type { WidgetTables } from '../widget/types';
import { readPageContent } from './read-page-content';
import type { PageRequestSource } from './types';

export async function readWidgetAsset(source: PageRequestSource, ticket: string, path: string) {
  const opened = source.streams.tickets.read(ticket);

  if (opened?.kind !== 'frame') {
    return null;
  }

  const shown = await readPageContent(source, opened);

  if (shown?.content.kind !== 'html') {
    return null;
  }

  const widget = shown.content.widget;
  const projects = source.readProjects?.()?.forScope('widgets');

  if (!widget || !projects || path === manifestPath || path === widget.entry) {
    return null;
  }

  const placement = await source.log.writer.db
    .$extendTables<WidgetTables>()
    .selectFrom('widget_instances as i')
    .innerJoin('device_widgets as w', 'w.widget_id', 'i.widget_id')
    .select('w.widget_id')
    .where('i.instance_id', '=', widget.instance)
    .where('w.published', '=', widget.revision)
    .where('i.retired', '=', 0)
    .where('w.retired', '=', 0)
    .executeTakeFirst();

  if (!placement) {
    return null;
  }

  const snapshot = { project: placement.widget_id, revision: widget.revision };

  const entries = await projects.list(snapshot, '');

  if ('error' in entries) {
    return null;
  }

  const file = entries.find((entry) => entry.path === path);

  if (!file) {
    return null;
  }

  const bytes = await projects.read(snapshot, { file: file.file });

  return 'error' in bytes ? null : { mediaType: file.mediaType, bytes };
}
