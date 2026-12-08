import type { Projection } from '@heynixie/log/records';
import { callDoNotDisturbSetCodec } from '../record/call-do-not-disturb-set-codec';
import type { CallsTables } from '../types';

const settingRowID = 1;

// The one row of the user's do-not-disturb setting, which holds what the newest record set.
export const doNotDisturbProjection: Projection = {
  table: 'call_do_not_disturb',
  keyColumn: 'id',
  fold: async (tx, record) => {
    if (record.kind !== callDoNotDisturbSetCodec.kind) {
      return [];
    }

    const set = callDoNotDisturbSetCodec.decode(record.payload);
    const isOn = set.on ? 1 : 0;

    await tx
      .$extendTables<CallsTables>()
      .insertInto('call_do_not_disturb')
      .values({ id: settingRowID, is_on: isOn, updated_sequence: record.sequence })
      .onConflict((conflict) =>
        conflict.column('id').doUpdateSet({ is_on: isOn, updated_sequence: record.sequence }),
      )
      .execute();

    return [String(settingRowID)];
  },
};
