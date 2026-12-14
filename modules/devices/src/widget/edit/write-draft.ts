import { withWriteTransaction } from '@heynixie/log/records';
import { readProjectCodec } from '@heynixie/projects';
import type { Edit } from '@heynixie/projects';
import { readWidget } from '../read/read-widget';
import { refuseProject } from '../refuse-project';
import { refuseWidget } from '../refuse-widget';
import type { WidgetContext, WidgetResult, WidgetTables } from '../types';
import { WidgetRollbackError } from '../widget-rollback-error';
import { writeWidgetCall } from './write-widget-call';

export async function writeDraft(
  ctx: WidgetContext,
  edit: Edit,
  name: string,
): Promise<WidgetResult> {
  const stage = await ctx.projects.stage(edit, `widget:${ctx.callSequence}`);

  if ('error' in stage) {
    return refuseProject(stage);
  }

  try {
    return await withWriteTransaction(ctx.options.log.writer, async (tx) => {
      const current = { ...ctx.options.log, writer: { ...ctx.options.log.writer, db: tx } };
      const db = tx.$extendTables<WidgetTables>();

      if (stage.write !== null) {
        const held = await db
          .selectFrom('device_widgets')
          .select('retired')
          .where('widget_id', '=', stage.snapshot.project)
          .executeTakeFirst();

        if (held?.retired === 1) {
          return refuseWidget('RETIRED', 'Restore the definition before editing it.');
        }

        const named = await readWidget(current, name);

        if (named && named.row.widget_id !== stage.snapshot.project) {
          return refuseWidget('NAME_IN_USE', 'Choose a different widget name.');
        }
      }

      const snapshot = await ctx.projects.apply(tx, stage);

      const result = { widget: snapshot.project, revision: snapshot.revision };

      if (stage.write === null || snapshot.revision !== stage.snapshot.revision) {
        return { result };
      }

      const codec = await readProjectCodec(current, 'widgets', snapshot.project);

      if (!codec) {
        throw new WidgetRollbackError('UNAVAILABLE', 'The project key is unavailable.');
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
