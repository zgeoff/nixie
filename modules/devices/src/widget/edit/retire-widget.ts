import { withWriteTransaction } from '@heynixie/log/records';
import type { z } from 'zod';
import { readWidgetReferences } from '../../layout/read-widget-references';
import { readInstance } from '../read/read-instance';
import { readWidget } from '../read/read-widget';
import { refuseWidget } from '../refuse-widget';
import type { retireSchema } from '../schema/manifest-schema';
import type { WidgetContext, WidgetResult, WidgetTables } from '../types';
import { writeInstance } from './write-instance';
import { writeWidgetChange } from './write-widget-change';

export function retireWidget(
  ctx: WidgetContext,
  input: z.output<typeof retireSchema>,
): Promise<WidgetResult> {
  if ((input.widget === undefined) === (input.instance === undefined)) {
    return Promise.resolve(refuseWidget('TARGET', 'Give one widget or instance.'));
  }

  if (input.instance !== undefined && input.retired === false) {
    const replacement = input.inputs === undefined ? {} : { inputs: input.inputs, replace: true };

    return writeInstance(ctx, { instance: input.instance, ...replacement }, true);
  }

  if (input.inputs !== undefined) {
    return Promise.resolve(
      refuseWidget('INVALID_INPUTS', 'Supply replacement inputs only when restoring an instance.'),
    );
  }

  return withWriteTransaction(ctx.options.log.writer, async (tx) => {
    const db = tx.$extendTables<WidgetTables>();
    const log = { ...ctx.options.log, writer: { ...ctx.options.log.writer, db: tx } };

    if (input.instance !== undefined) {
      const held = await readInstance(log, input.instance);

      if (!held) {
        return refuseWidget('MISSING', 'Unknown instance.');
      }

      const id = held.row.instance_id;

      const placements = await readWidgetReferences(tx, id, log.writer.clock.now());

      if (placements.length > 0) {
        return refuseWidget('IN_USE', 'Detach this instance from all layouts first.', {
          placements: placements.map((item) => ({
            device: item.device,
            region: item.region,
            layout: item.layout,
          })),
        });
      }

      await db
        .updateTable('widget_instances')
        .set({ retired: 1 })
        .where('instance_id', '=', id)
        .execute();

      await writeWidgetChange(ctx, tx, held.row.widget_id, id);

      return { result: { instance: id, retired: true } };
    }

    const widget = await readWidget(log, input.widget ?? '');

    if (!widget) {
      return refuseWidget('MISSING', 'Unknown widget.');
    }

    const id = widget.row.widget_id;
    const retired = input.retired ?? true;

    const active = await db
      .selectFrom('widget_instances')
      .select('instance_id')
      .where('widget_id', '=', id)
      .where('retired', '=', 0)
      .execute();

    if (retired && active.length > 0) {
      return refuseWidget('IN_USE', 'Retire the active instances first.', {
        instances: active.map((item) => item.instance_id),
      });
    }

    await db
      .updateTable('device_widgets')
      .set({ retired: retired ? 1 : 0 })
      .where('widget_id', '=', id)
      .execute();

    await writeWidgetChange(ctx, tx, id);

    return { result: { widget: id, retired } };
  });
}
