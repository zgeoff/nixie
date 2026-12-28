import { expect, test } from 'bun:test';
import { buildNixieCapabilities } from '../build-nixie-capabilities.ts';
import { keepRows } from './keep-rows.ts';

test('it takes a row out of every way a caller reads the table, and keeps the others', () => {
  const table = buildNixieCapabilities({
    hasCode: false,
    hasComputer: false,
    hasScripts: false,
    hasRenderer: false,
    features: [],
  });

  const kept = keepRows(table, (name) => name !== 'agents.list');

  expect({
    rows: kept.rows,
    you: kept.for('you'),
    conversation: kept.forKind('conversation'),
  }).toStrictEqual({
    rows: table.rows.filter((name) => name !== 'agents.list'),
    you: table.for('you').filter((name) => name !== 'agents.list'),
    conversation: table.forKind('conversation').filter((name) => name !== 'agents.list'),
  });
});
