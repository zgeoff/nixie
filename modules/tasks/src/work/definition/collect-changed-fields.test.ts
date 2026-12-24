import { expect, test } from 'bun:test';
import { buildNewDefinition } from './build-new-definition.ts';
import { collectChangedFields } from './collect-changed-fields.ts';

test('it finds nothing changed when a list only has another order', () => {
  const base = buildNewDefinition('time.repeats');
  const uses = { 'notes.list': 1, 'web.fetch': 2 };
  const before = { ...base, skills: ['knots', 'tides'], limits: { ...base.limits, uses } };

  const after = {
    ...base,
    skills: ['tides', 'knots'],
    limits: { ...base.limits, uses: { 'web.fetch': 2, 'notes.list': 1 } },
  };

  expect(collectChangedFields(before, after)).toStrictEqual([]);
});

test('it finds each part that differs, and tells no list from an empty one', () => {
  const before = buildNewDefinition('time.repeats');

  const after = {
    ...before,
    actions: [],
    context: { persona: true, memory: false },
    limits: { turns: 4, dollars: null, uses: { 'web.fetch': 2 } },
    report: 'none' as const,
    skills: [],
    ownNotes: true,
  };

  expect(collectChangedFields(before, after)).toStrictEqual([
    'actions',
    'memory',
    'turns',
    'uses',
    'report',
    'skills',
    'ownNotes',
  ]);
});
