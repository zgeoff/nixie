import { expect, test } from 'bun:test';
import { buildMockV1TaskTriggerRow, buildMockV1VersionRow } from '../test-utils';
import { collectDisabledNames } from './collect-disabled-names';

test.each([
  ['its newest version is off', [true, false], false, ['Tides']],
  ['it was turned on again since', [false, true], false, []],
  ['a schedule runs an older version of it', [true, false], true, []],
])('it names a definition only while it is off: %s', (_case, enabled, isArmed, expected) => {
  const versions = enabled.map((isEnabled, index) =>
    buildMockV1VersionRow({
      definition_hash: `h${String(index)}`,
      definition_id: 'tides',
      form: JSON.stringify({ name: 'Tides', brief: 'b', enabled: isEnabled }),
    }),
  );

  const trigger = buildMockV1TaskTriggerRow({ definition_id: 'tides', definition_hash: 'h0' });
  const armed = isArmed ? [trigger] : [];

  expect(collectDisabledNames(versions, armed)).toStrictEqual(expected);
});
