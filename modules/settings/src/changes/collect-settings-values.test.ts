import { expect, test } from 'bun:test';
import { z } from 'zod';
import { collectSettingsValues } from './collect-settings-values.ts';

function setupTest() {
  return {
    schema: z.object({
      zone: z.string().min(1),
      wakeAfterMs: z.number().int().positive().nullable(),
    }),
  };
}

test('it gives the defaults when nothing is stored', () => {
  const ctx = setupTest();

  expect(collectSettingsValues(ctx.schema, { zone: 'UTC', wakeAfterMs: null }, [])).toStrictEqual({
    values: { zone: 'UTC', wakeAfterMs: null },
    issues: [],
  });
});

test('it takes each stored value over its default', () => {
  const ctx = setupTest();

  expect(
    collectSettingsValues(ctx.schema, { zone: 'UTC', wakeAfterMs: null }, [
      { key: 'wakeAfterMs', kind: 'present', value: 900_000 },
    ]),
  ).toStrictEqual({ values: { zone: 'UTC', wakeAfterMs: 900_000 }, issues: [] });
});

test.each([
  ['a value of the wrong type', 'soon'],
  ['a value the schema now refuses', -5],
  ['a missing value', undefined],
])('it reads the default and names the key for %s', (_name, value) => {
  const ctx = setupTest();

  expect(
    collectSettingsValues(ctx.schema, { zone: 'UTC', wakeAfterMs: null }, [
      { key: 'wakeAfterMs', kind: 'present', value },
    ]),
  ).toStrictEqual({
    values: { zone: 'UTC', wakeAfterMs: null },
    issues: [
      {
        key: 'wakeAfterMs',
        message:
          'the stored value of wakeAfterMs no longer fits the schema, so its default applies',
      },
    ],
  });
});

test('it reads the default and names the key for a damaged value, never as erased', () => {
  const ctx = setupTest();

  expect(
    collectSettingsValues(ctx.schema, { zone: 'UTC', wakeAfterMs: null }, [
      { key: 'zone', kind: 'damaged', detail: 'the payload does not open' },
    ]),
  ).toStrictEqual({
    values: { zone: 'UTC', wakeAfterMs: null },
    issues: [
      {
        key: 'zone',
        message:
          'the stored value of zone is damaged, so its default applies: the payload does not open',
      },
    ],
  });
});

test('it reads the default with no issue for an erased value', () => {
  const ctx = setupTest();

  expect(
    collectSettingsValues(ctx.schema, { zone: 'UTC', wakeAfterMs: null }, [
      { key: 'zone', kind: 'erased' },
    ]),
  ).toStrictEqual({ values: { zone: 'UTC', wakeAfterMs: null }, issues: [] });
});

test('it leaves out a stored key the schema no longer names', () => {
  const ctx = setupTest();

  expect(
    collectSettingsValues(ctx.schema, { zone: 'UTC', wakeAfterMs: null }, [
      { key: 'bedCount', kind: 'present', value: 4 },
    ]),
  ).toStrictEqual({ values: { zone: 'UTC', wakeAfterMs: null }, issues: [] });
});

test('it leaves out a stored key that every object has and the schema does not name', () => {
  const ctx = setupTest();

  expect(
    collectSettingsValues(ctx.schema, { zone: 'UTC', wakeAfterMs: null }, [
      { key: 'constructor', kind: 'present', value: 'soon' },
    ]),
  ).toStrictEqual({ values: { zone: 'UTC', wakeAfterMs: null }, issues: [] });
});
