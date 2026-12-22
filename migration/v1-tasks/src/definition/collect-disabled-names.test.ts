import { expect, test } from 'bun:test';
import {
  buildMockV1TaskSource,
  buildMockV1TaskTriggerRow,
  buildMockV1VersionRow,
} from '../test-utils';
import { collectDisabledNames } from './collect-disabled-names';

test.each<{
  title: string;
  enabled: boolean[];
  armedHash?: string;
  changedTo?: string;
  expected: string[];
}>([
  { title: 'its newest version is off', enabled: [true, false], expected: ['Tides'] },
  { title: 'it was turned on again since', enabled: [false, true], expected: [] },
  {
    title: 'a schedule still runs a version of it',
    enabled: [true, false],
    armedHash: 'h0',
    expected: [],
  },
  {
    title: 'a change went back to an older version that is off',
    enabled: [false, true],
    changedTo: 'h0',
    expected: ['Tides'],
  },
])('it names a definition only while it is off: $title', (row) => {
  const versions = row.enabled.map((isEnabled, index) =>
    buildMockV1VersionRow({
      definition_hash: `h${String(index)}`,
      definition_id: 'tides',
      form: JSON.stringify({ name: 'Tides', brief: 'b', enabled: isEnabled }),
    }),
  );

  const changes =
    row.changedTo === undefined
      ? []
      : [
          {
            change_id: 'change-1',
            definition_id: 'tides',
            operation: 'undo',
            definition_hash: row.changedTo,
            caller: 'owner',
            state: 'in_force',
          },
        ];

  const trigger = buildMockV1TaskTriggerRow({
    definition_id: 'tides',
    definition_hash: row.armedHash ?? null,
  });

  const source = buildMockV1TaskSource({ versions, triggers: [trigger], changes });

  expect(collectDisabledNames(source)).toStrictEqual(row.expected);
});
