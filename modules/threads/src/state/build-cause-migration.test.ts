import { expect, test } from 'bun:test';
import { z } from 'zod';
import { buildCauseMigration } from './build-cause-migration.ts';

test('it gives an opened thread the converted cause and keeps the rest of the event', () => {
  const old =
    '{"feature":"shed","kind":"path","cause":[],"startedBy":null,"operations":["shed.read"]}';

  const clear = z.record(z.string(), z.json()).parse(JSON.parse(old));

  const migration = buildCauseMigration({
    name: 'name-the-shed',
    convert: (feature, cause) => [...cause, { type: `${feature}.plot`, id: 'north' }],
  });

  expect(migration.up({ clear, payload: null })).toStrictEqual({
    clear: {
      feature: 'shed',
      kind: 'path',
      cause: [{ type: 'shed.plot', id: 'north' }],
      startedBy: null,
      operations: ['shed.read'],
    },
    payload: null,
  });
});
