import { expect, test } from 'bun:test';
import { buildNewDefinition } from './build-new-definition.ts';
import { collectChangedFields } from './collect-changed-fields.ts';

test('it finds nothing changed when a list only has another order', () => {
  const base = buildNewDefinition('time.repeats');

  const changed = collectChangedFields(
    { ...base, skills: ['knots', 'tides'] },
    { ...base, skills: ['tides', 'knots'] },
  );

  expect(changed).toStrictEqual([]);
});

test('it finds each part that differs, and tells no list from an empty one', () => {
  const before = buildNewDefinition('time.repeats');

  const after = {
    ...before,
    actions: [],
    context: { persona: true, memory: false },
    limits: { turns: 4, dollars: null },
    report: 'none' as const,
    skills: ['knots'],
    ownNotes: true,
  };

  expect(collectChangedFields(before, after)).toStrictEqual([
    'actions',
    'memory',
    'turns',
    'report',
    'skills',
    'ownNotes',
  ]);
});
