import { withWriteTransaction } from '@heynixie/log/records';
import type { z } from 'zod';
import { readWidget } from '../read/read-widget';
import { refuseWidget } from '../refuse-widget';
import { instanceSchema } from '../schema/manifest-schema';
import type { publishSchema } from '../schema/manifest-schema';
import { validateWidgetValue } from '../schema/validate-widget-value';
import type { WidgetContext, WidgetResult, WidgetTables } from '../types';
import { readPublication } from './read-publication';
import { writeWidgetChange } from './write-widget-change';

export async function publishWidget(
  ctx: WidgetContext,
  input: z.output<typeof publishSchema>,
): Promise<WidgetResult> {
  const publication = await readPublication(ctx, input);

  if ('refusalCode' in publication) {
    return publication;
  }

  const snapshot = publication.snapshot;

  return withWriteTransaction(ctx.options.log.writer, async (tx) => {
    const db = tx.$extendTables<WidgetTables>();
    const current = { ...ctx.options.log, writer: { ...ctx.options.log.writer, db: tx } };

    const widget = await readWidget(current, snapshot.project);

    if (!widget || widget.row.retired === 1 || widget.row.draft !== snapshot.revision) {
      return refuseWidget('STALE', 'Reload the current draft before publishing.');
    }

    const instances = await db
      .selectFrom('widget_instances')
      .selectAll()
      .where('widget_id', '=', snapshot.project)
      .where('retired', '=', 0)
      .execute();

    const errors: string[] = [];

    for (const instance of instances) {
      const raw = await widget.codec.open(instance.instance_id, instance.state);

      const state = instanceSchema.parse(raw);

      errors.push(
        ...validateWidgetValue(
          publication.bundle.manifest.inputs,
          state.inputs,
          instance.instance_id,
        ),
      );
    }

    if (errors.length > 0) {
      return refuseWidget('INVALID_INPUTS', 'Update these instances before publishing.', {
        errors,
      });
    }

    const sealed = await widget.codec.seal(`live:${snapshot.revision}`, {
      manifest: publication.bundle.manifest,
      html: publication.bundle.html,
      files: [],
    });

    await ctx.projects.pin(tx, snapshot, 'published');

    await db
      .updateTable('device_widgets')
      .set({ published: snapshot.revision, bundle: sealed, call_sequence: ctx.callSequence })
      .where('widget_id', '=', snapshot.project)
      .execute();

    await writeWidgetChange(ctx, tx, snapshot.project);

    return { result: { published: snapshot.revision } };
  });
}
