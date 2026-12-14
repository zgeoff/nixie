import { writeRecordsInTransaction } from '@heynixie/log/records';
import type { WriteTransaction } from '@heynixie/log/records';
import type { WidgetContext } from '../types';
import { writeWidgetCall } from './write-widget-call';

export async function writeWidgetChange(
  ctx: WidgetContext,
  tx: WriteTransaction,
  widget: string,
  instance?: string,
) {
  await writeWidgetCall(tx, widget, ctx.callSequence);

  await writeRecordsInTransaction(tx, ctx.options.log, [
    {
      kind: 'widget.changed',
      definitions: ctx.options.definitions(),
      thread: ctx.thread,
      payload: { widget, call: ctx.callSequence, ...(instance === undefined ? {} : { instance }) },
    },
  ]);
}
