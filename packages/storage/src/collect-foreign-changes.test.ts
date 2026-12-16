import { expect, test } from 'bun:test';
import { collectForeignChanges } from './collect-foreign-changes.ts';

test('it allows objects the owner creates on its own tables', () => {
  const after = [
    {
      type: 'table',
      name: 'alpha_items',
      table: 'alpha_items',
      definition: 'CREATE TABLE alpha_items (id TEXT)',
    },
    {
      type: 'index',
      name: 'alpha_items_id',
      table: 'alpha_items',
      definition: 'CREATE INDEX alpha_items_id ON alpha_items (id)',
    },
  ];

  expect(collectForeignChanges('alpha', [], after)).toStrictEqual([]);
});

test('it ignores another owner object that did not change', () => {
  const beta = {
    type: 'table',
    name: 'beta_notes',
    table: 'beta_notes',
    definition: 'CREATE TABLE beta_notes (id TEXT)',
  };

  expect(collectForeignChanges('alpha', [beta], [beta])).toStrictEqual([]);
});

test('it reports another owner table whose definition changed', () => {
  const before = {
    type: 'table',
    name: 'beta_notes',
    table: 'beta_notes',
    definition: 'CREATE TABLE beta_notes (id TEXT)',
  };

  const after = { ...before, definition: 'CREATE TABLE beta_notes (id TEXT, stolen TEXT)' };

  expect(collectForeignChanges('alpha', [before], [after])).toStrictEqual([after]);
});

test('it reports another owner table that disappeared', () => {
  const beta = {
    type: 'table',
    name: 'beta_notes',
    table: 'beta_notes',
    definition: 'CREATE TABLE beta_notes (id TEXT)',
  };

  expect(collectForeignChanges('alpha', [beta], [])).toStrictEqual([beta]);
});

test('it reports an object under the owner prefix that sits on another owner table', () => {
  const index = {
    type: 'index',
    name: 'alpha_peek',
    table: 'beta_notes',
    definition: 'CREATE INDEX alpha_peek ON beta_notes (id)',
  };

  expect(collectForeignChanges('alpha', [], [index])).toStrictEqual([index]);
});

test('it does not treat a longer owner name as the same prefix', () => {
  const table = {
    type: 'table',
    name: 'alphabet_items',
    table: 'alphabet_items',
    definition: 'CREATE TABLE alphabet_items (id TEXT)',
  };

  expect(collectForeignChanges('alpha', [], [table])).toStrictEqual([table]);
});
