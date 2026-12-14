import { bundleSchema } from '../schema/manifest-schema';
import type { WidgetLog } from '../types';
import { WidgetError } from '../widget-error';
import { readWidget } from './read-widget';

export async function readPublished(log: WidgetLog, reference: string) {
  const widget = await readWidget(log, reference);

  if (!widget || widget.row.retired === 1) {
    throw new WidgetError('MISSING', 'Choose an active widget.');
  }

  if (widget.row.published === null || widget.row.bundle === null) {
    throw new WidgetError('UNPUBLISHED', 'Publish the widget first.');
  }

  const raw = await widget.codec.open(`live:${widget.row.published}`, widget.row.bundle);

  return { ...widget, revision: widget.row.published, bundle: bundleSchema.parse(raw) };
}
