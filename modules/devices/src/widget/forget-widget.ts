import { isDeepStrictEqual } from 'node:util';
import type { Log, WriteTransaction } from '@heynixie/log/records';
import type { Projects } from '@heynixie/projects';
import { sql } from 'kysely';
import { readWidgetForget } from './read-widget-forget';
import type { WidgetTables } from './types';
import { WidgetRollbackError } from './widget-rollback-error';

interface Confirmation {
  readonly widget: string;
  readonly name: string;
  readonly instances: readonly { readonly instance: string; readonly name: string }[];
}

export async function forgetWidget(
  log: Log,
  projects: Projects,
  expected: Confirmation,
  writeInTransaction?: (tx: WriteTransaction) => Promise<void>,
) {
  const widget = expected.widget;
  const store = projects.forScope('widgets');

  try {
    return await projects.forget(widget, async (tx) => {
      const current = { ...log, writer: { ...log.writer, db: tx } };

      const preview = await readWidgetForget(current, widget);

      if (!preview) {
        throw new WidgetRollbackError(
          'IN_USE',
          'Retire the widget and detach its instances first.',
        );
      }

      if (
        !isDeepStrictEqual(preview, { widget, name: expected.name, instances: expected.instances })
      ) {
        throw new WidgetRollbackError('STALE', 'Check the current list of instances first.');
      }

      await writeInTransaction?.(tx);

      await sql`insert or ignore into project_copies (project_id, sequence)
          select ${widget}, r.sequence from records r join widget_instances i
          on json_extract(r.payload, '$.instance') = i.instance_id
          where i.widget_id = ${widget} and r.kind in ('device.region_shown', 'device.page_event')`.execute(
        tx,
      );

      await store.unpin(tx, widget, 'working');
      await store.unpin(tx, widget, 'published');

      await tx
        .$extendTables<WidgetTables>()
        .deleteFrom('device_widgets')
        .where('widget_id', '=', widget)
        .execute();
    });
  } catch (error) {
    if (error instanceof WidgetRollbackError) {
      return error.code === 'STALE'
        ? ({ error: 'stale' } as const)
        : ({ error: 'in_use' } as const);
    }

    throw error;
  }
}
