import { isJSONWithin, pageMessageLimitBytes } from '@heynixie/contract';
import { createShortID } from '@heynixie/db/database';
import { withWriteTransaction } from '@heynixie/log/records';
import type { z } from 'zod';
import { readInstance } from '../read/read-instance';
import { readPublished } from '../read/read-published';
import { refuseWidget } from '../refuse-widget';
import { instanceSchema } from '../schema/manifest-schema';
import type { instantiateSchema, setInputsSchema } from '../schema/manifest-schema';
import { validateWidgetValue } from '../schema/validate-widget-value';
import type { WidgetContext, WidgetResult, WidgetTables } from '../types';
import { writeWidgetChange } from './write-widget-change';

type Input = z.output<typeof instantiateSchema> | z.output<typeof setInputsSchema>;

export function writeInstance(
  ctx: WidgetContext,
  input: Input,
  restoring = false,
): Promise<WidgetResult> {
  return withWriteTransaction(ctx.options.log.writer, async (tx) => {
    const log = { ...ctx.options.log, writer: { ...ctx.options.log.writer, db: tx } };
    const db = tx.$extendTables<WidgetTables>();
    const held = 'instance' in input ? await readInstance(log, input.instance) : null;

    if ('instance' in input && (!held || (!restoring && held.row.retired === 1))) {
      return refuseWidget('MISSING', 'Choose an active instance.');
    }

    const reference = 'widget' in input ? input.widget : held?.row.widget_id;
    const name = input.name ?? held?.state.name;

    if (name === undefined || reference === undefined) {
      return refuseWidget('MISSING', 'Give a name and widget.');
    }

    const widget = await readPublished(log, reference);

    if ('refusalCode' in widget) {
      return widget;
    }

    const prior = held?.state.inputs ?? {};
    const replace = 'replace' in input && input.replace;
    const values = replace ? (input.inputs ?? {}) : { ...prior, ...input.inputs };
    const state = instanceSchema.parse({ name, inputs: values });

    if (!isJSONWithin(state.inputs, pageMessageLimitBytes)) {
      return refuseWidget('TOO_LARGE', 'Keep inputs under 16 KiB.');
    }

    const errors = validateWidgetValue(widget.bundle.manifest.inputs, state.inputs, 'inputs');

    if (errors.length > 0) {
      return refuseWidget(
        'INVALID_INPUTS',
        'Fix the fields that do not match the published schema.',
        { errors },
      );
    }

    const named = await readInstance(log, name);

    if (named && named.row.instance_id !== held?.row.instance_id) {
      return refuseWidget('NAME_IN_USE', 'Choose a different instance name.');
    }

    const id = held?.row.instance_id ?? createShortID();

    const sealed = await widget.codec.seal(id, state);

    if (held) {
      await db
        .updateTable('widget_instances')
        .set({ state: sealed, retired: 0 })
        .where('instance_id', '=', id)
        .execute();
    } else {
      const created = await db
        .insertInto('widget_instances')
        .values({ widget_id: widget.row.widget_id, instance_id: id, state: sealed, retired: 0 })
        .onConflict((builder) => builder.doNothing())
        .returning('instance_id')
        .executeTakeFirst();

      if (!created) {
        return refuseWidget('CONFLICT', 'Retry to draw a new instance ID.');
      }
    }

    await writeWidgetChange(ctx, tx, widget.row.widget_id, id);

    if (!held) {
      return { result: { instance: id }, copies: [widget.row.widget_id] };
    }

    const views = ctx.options.streams.readViews(id);

    return {
      result: {
        instance: id,
        inputs: state.inputs,
        ...(restoring
          ? { retired: false }
          : {
              mounted: views.length,
              listening: views.filter((view) => view.handlers.includes('onInputsChanged')).length,
            }),
      },
      copies: [widget.row.widget_id],
    };
  });
}
