import { writeRecords } from '@heynixie/log/records';
import { callDoNotDisturbSetCodec } from '../record/call-do-not-disturb-set-codec';
import type { CallsContext } from '../types';

// Records the user's do-not-disturb setting, which the projection folds into its one row.
export async function writeDoNotDisturb(context: CallsContext, on: boolean): Promise<void> {
  await writeRecords(context.log, [
    {
      kind: callDoNotDisturbSetCodec.kind,
      definitions: context.definitions(),
      payload: callDoNotDisturbSetCodec.encode({ on }),
    },
  ]);
}
