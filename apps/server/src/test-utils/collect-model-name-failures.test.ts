import { expect, test } from 'bun:test';
import { collectModelNameFailures } from './collect-model-name-failures';

test.each([
  { case: 'distinct names', names: ['beds.read', 'beds.water'] },
  { case: 'a name that reaches the model at 64 characters', names: [`beds.${'w'.repeat(47)}`] },
])('it finds no failure among $case', (row) => {
  expect(collectModelNameFailures(row.names)).toStrictEqual([]);
});

test('it refuses 2 tools that reach the model under one name', () => {
  expect(collectModelNameFailures(['beds.water', 'beds_water', 'beds.read'])).toStrictEqual([
    'beds.water, beds_water each reach the model as mcp__nixie__beds_water',
  ]);
});

test('it refuses a tool whose name reaches the model past 64 characters', () => {
  const name = `beds.${'w'.repeat(48)}`;

  expect(collectModelNameFailures([name])).toStrictEqual([
    `${name} reaches the model as mcp__nixie__beds_${'w'.repeat(48)}, which is longer than 64 characters`,
  ]);
});
