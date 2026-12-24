import type { ScreensRead } from '../types.ts';
import { readInstanceRows } from './read-instance-rows.ts';
import type { InstanceFilter, InstanceRow } from './read-instance-rows.ts';

export interface Instance extends InstanceRow {
  // the widget's published revision, and the action that published it
  readonly revision: number;
  readonly publishActionID: string;
  readonly publishSeq: number;
}

// The instances that the filter names, each with what its widget shows now.
export async function readInstances(
  tx: ScreensRead,
  filter: InstanceFilter,
): Promise<readonly Instance[]> {
  const rows = await readInstanceRows(tx, filter);

  const published = await tx.db
    .selectFrom('screens_widgets')
    .select(['widget_id', 'revision', 'action_id', 'seq'])
    .execute();

  return rows.flatMap((row) => {
    const widget = published.find((one) => one.widget_id === row.widgetID);

    return widget === undefined
      ? []
      : [
          {
            ...row,
            revision: widget.revision,
            publishActionID: widget.action_id,
            publishSeq: widget.seq,
          },
        ];
  });
}
