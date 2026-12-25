import { expect, test } from 'bun:test';
import {
  buildMockV1TaskSource,
  buildMockV1TaskTriggerRow,
  buildMockV1VersionRow,
} from '../test-utils';
import { collectTurnedOffVersions } from './collect-turned-off-versions';

interface Row {
  readonly title: string;
  readonly forms: readonly object[];
  readonly armedHash?: string;
  readonly changedTo?: string | null;
  readonly folder?: string;
  readonly firedIDs?: readonly string[];
  readonly expected: readonly string[];
}

test.each<Row>([
  {
    title: 'its newest version is off',
    forms: [{ enabled: true }, { enabled: false }],
    expected: ['h1'],
  },
  {
    title: 'it was turned on again since',
    forms: [{ enabled: false }, { enabled: true }],
    expected: [],
  },
  {
    title: 'a schedule still runs a version of it',
    forms: [{ enabled: true }, { enabled: false }],
    armedHash: 'h0',
    expected: [],
  },
  {
    title: 'a change went back to an older version that is off',
    forms: [{ enabled: false }, { enabled: true }],
    changedTo: 'h0',
    expected: ['h0'],
  },
  { title: 'a change removed it', forms: [{ enabled: false }], changedTo: null, expected: [] },
  { title: 'the folder holds it', forms: [{ enabled: false }], folder: 'tides', expected: ['h0'] },
  {
    title: 'the folder holds it at an older version that is off',
    forms: [{ enabled: false }, { enabled: true }],
    folder: 'tides',
    expected: ['h0'],
  },
  {
    title: 'the folder holds it no more',
    forms: [{ enabled: false }],
    folder: 'knots',
    expected: [],
  },
  {
    title: 'a change put it in force, so the folder never held it',
    forms: [{ enabled: false }],
    folder: 'knots',
    changedTo: 'h0',
    expected: ['h0'],
  },
  {
    title: 'its only time already ran',
    forms: [{ enabled: false, trigger: { at: '2026-03-02T09:00:00Z' } }],
    firedIDs: ['tides'],
    expected: [],
  },
  {
    title: 'its only time never ran',
    forms: [{ enabled: false, trigger: { at: '2026-03-02T09:00:00Z' } }],
    expected: ['h0'],
  },
  {
    title: 'it is a reminder in the conversation',
    forms: [{ enabled: false, target: 'conversation' }],
    expected: [],
  },
])('it finds a turned-off definition only while it is there and has work left: $title', (row) => {
  const versions = row.forms.map((form, index) =>
    buildMockV1VersionRow({
      definition_hash: `h${String(index)}`,
      definition_id: 'tides',
      form: JSON.stringify(form),
    }),
  );

  const changedTo = row.changedTo === undefined ? [] : [row.changedTo];

  const source = buildMockV1TaskSource({
    versions,
    triggers: [
      buildMockV1TaskTriggerRow({
        definition_id: 'tides',
        definition_hash: row.armedHash ?? null,
      }),
    ],
    changes: changedTo.map((hash) => ({
      change_id: 'change-1',
      definition_id: 'tides',
      operation: 'undo',
      definition_hash: hash,
      caller: 'owner',
      state: 'in_force',
    })),
    keyDefinitionIDs: row.firedIDs ?? [],
    folderTasks:
      row.folder === undefined ? null : [{ definition_id: row.folder, definition_hash: 'h0' }],
  });

  expect(collectTurnedOffVersions(source).map((version) => version.definition_hash)).toStrictEqual([
    ...row.expected,
  ]);
});
