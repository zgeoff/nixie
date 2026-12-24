import { expect, test } from 'bun:test';
import { buildMockV1TaskRow } from '../test-utils/build-mock-v1-task-row';
import { buildMockV1TaskSource } from '../test-utils/build-mock-v1-task-source';
import { buildMockV1TaskTriggerRow } from '../test-utils/build-mock-v1-task-trigger-row';
import { buildMockV1VersionRow } from '../test-utils/build-mock-v1-version-row';
import { collectRestingVersions } from './collect-resting-versions';

test.each([
  { title: 'whose task waits', state: 'waiting', isFound: true },
  { title: 'whose task ended', state: 'done', isFound: false },
  { title: 'whose task waits, with a schedule', state: 'waiting', armedBy: 'h1', isFound: false },
  {
    title: 'whose task waits, that lost its schedule',
    state: 'waiting',
    armedBy: null,
    isFound: true,
  },
  {
    title: 'whose task waits after v1 deleted it',
    state: 'waiting',
    armedBy: null,
    isGone: true,
    isFound: false,
  },
  { title: 'whose task waits, turned off', state: 'waiting', isOff: true, isFound: false },
  { title: 'that a change lets a message wake', state: 'done', change: 'h1', isFound: true },
  { title: 'that a change removed', state: 'waiting', change: null, isFound: false },
])('it finds a definition $title: $isFound', (row) => {
  const version = buildMockV1VersionRow({
    definition_id: 'tides',
    definition_hash: 'h1',
    form: JSON.stringify({ name: 'Tides', wakeable: true, enabled: row.isOff !== true }),
  });

  const changed = row.change === undefined ? [] : [row.change];

  const changes = changed.map((hash) => ({
    change_id: 'change-1',
    definition_id: 'tides',
    operation: 'define',
    definition_hash: hash,
    caller: 'conversation',
    state: 'in_force',
  }));

  const hash = row.isGone === true ? null : 'h1';
  const expected = row.isFound ? [version] : [];

  const armed =
    row.armedBy === undefined ? [] : [{ definition_id: 'tides', definition_hash: row.armedBy }];

  const found = collectRestingVersions(
    buildMockV1TaskSource({
      versions: [version],
      tasks: [
        buildMockV1TaskRow({ definition_id: 'tides', definition_hash: hash, state: row.state }),
      ],
      triggers: armed.map((fields) => buildMockV1TaskTriggerRow(fields)),
      changes,
    }),
  );

  expect(found).toStrictEqual(expected);
});
