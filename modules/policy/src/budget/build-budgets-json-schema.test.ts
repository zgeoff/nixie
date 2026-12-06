import { expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Validator } from '@cfworker/json-schema';
import { buildBudgetsJSONSchema } from './build-budgets-json-schema';

function setupTest() {
  const validator = new Validator(buildBudgetsJSONSchema(), '2020-12', false);

  return { validate: (data: unknown) => validator.validate(data) };
}

test('it matches the committed definitions-budgets.schema.json', async () => {
  const committed = await readFile(
    join(import.meta.dir, '..', '..', 'definitions-budgets.schema.json'),
    'utf8',
  );

  expect(`${JSON.stringify(buildBudgetsJSONSchema(), null, 2)}\n`).toBe(committed);
});

test('it accepts a budgets file with a spend budget and a tool budget', () => {
  const ctx = setupTest();

  const result = ctx.validate(
    Bun.YAML.parse(
      'shopping-month:\n  counts: spend\n  limit: 100\n  period: month\nsearch-day:\n  counts: tool:search\n  limit: 5\n  period: day\n',
    ),
  );

  expect(result.errors).toStrictEqual([]);
});

test('it refuses a budget with no limit', () => {
  const ctx = setupTest();

  const result = ctx.validate(
    Bun.YAML.parse('shopping-month:\n  counts: spend\n  period: month\n'),
  );

  expect(result.errors).toContainEqual(
    expect.objectContaining({ instanceLocation: '#/shopping-month' }),
  );
});
