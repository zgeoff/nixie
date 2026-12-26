import { expect, onTestFinished, test } from 'bun:test';
import { createV1TestSource } from '@heynixie/v1-import/test-utils';
import { buildV1DoNotDisturbSQL } from './build-v1-do-not-disturb-sql.ts';

test.each([
  [1, [{ id: 1, is_on: 1, updated_sequence: 1 }]],
  [null, []],
])('#buildV1DoNotDisturbSQL makes the table for the switch %p', (isOn, rows) => {
  const v1 = createV1TestSource({ records: [], extraSQL: buildV1DoNotDisturbSQL(isOn) });

  onTestFinished(() => {
    v1.close();
  });

  expect(v1.source.all('select * from call_do_not_disturb')).toStrictEqual(rows);
});
