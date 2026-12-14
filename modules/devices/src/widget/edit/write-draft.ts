import { withWriteTransaction } from '@heynixie/log/records';
import { ProjectError, readProjectCodec } from '@heynixie/projects';
import type { Edit } from '@heynixie/projects';
import { readWidget } from '../read/read-widget';
import type { WidgetContext, WidgetResult, WidgetTables } from '../types';
import { WidgetError } from '../widget-error';
import { writeWidgetCall } from './write-widget-call';

export async function writeDraft(
  ctx: WidgetContext,
  edit: Edit,
  name: string,
): Promise<WidgetResult> {
  const stage = await ctx.projects.stage(edit, `widget:${ctx.callSequence}`);

  if ('error' in stage) {
    throw new ProjectError(stage);
  }

  try {
    return await withWriteTransaction(ctx.options.log.writer, async (tx) => {
      const current = { ...ctx.options.log, writer: { ...ctx.options.log.writer, db: tx } };

      const snapshot = await ctx.projects.apply(tx, stage);

      const db = tx.$extendTables<WidgetTables>();

      const held = await db
        .selectFrom('device_widgets')
        .selectAll()
        .where('widget_id', '=', snapshot.project)
        .executeTakeFirst();

      const result = { widget: snapshot.project, revision: snapshot.revision };

      if (stage.write === null || snapshot.revision !== stage.snapshot.revision) {
        return { result };
      }

      if (held?.retired === 1) {
        throw new WidgetError('RETIRED', 'Restore the definition before editing it.');
      }

      const named = await readWidget(current, name);

      if (named && named.row.widget_id !== snapshot.project) {
        throw new WidgetError('NAME_IN_USE', 'Choose a different widget name.');
      }

      const codec = await readProjectCodec(current, 'widgets', snapshot.project);

      if (!codec) {
        throw new WidgetError('UNAVAILABLE', 'The project key is unavailable.');
      }

      const sealed = await codec.seal('name', name);

      await db
        .insertInto('device_widgets')
        .values({
          widget_id: snapshot.project,
          draft: snapshot.revision,
          name: sealed,
          published: null,
          bundle: null,
          call_sequence: null,
          retired: 0,
        })
        .onConflict((builder) =>
          builder.column('widget_id').doUpdateSet({ draft: snapshot.revision, name: sealed }),
        )
        .execute();

      await ctx.projects.pin(tx, snapshot, 'working');

      await writeWidgetCall(tx, snapshot.project, ctx.callSequence);

      return { result, copies: [snapshot.project] };
    });
  } finally {
    await ctx.projects.discard(stage);
  }
}
