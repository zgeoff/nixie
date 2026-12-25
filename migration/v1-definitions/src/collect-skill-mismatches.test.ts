import { expect, test } from 'bun:test';
import { collectSkillMismatches } from './collect-skill-mismatches.ts';

test('#collectSkillMismatches finds a skill with the wrong version or state, a missing one and an extra one', () => {
  const mismatches = collectSkillMismatches(
    [
      {
        name: 'compost',
        version: 'v1',
        files: {},
        writtenAtMs: 1,
        retiredAtMs: null,
        isUndone: false,
        sourceSequences: [],
      },
      {
        name: 'mulch',
        version: 'v2',
        files: {},
        writtenAtMs: 1,
        retiredAtMs: 2,
        isUndone: false,
        sourceSequences: [],
      },
      {
        name: 'hedges',
        version: 'v3',
        files: {},
        writtenAtMs: 1,
        retiredAtMs: null,
        isUndone: false,
        sourceSequences: [],
      },
      {
        name: 'rows',
        version: 'v4',
        files: {},
        writtenAtMs: 1,
        retiredAtMs: null,
        isUndone: false,
        sourceSequences: [],
      },
    ],
    [
      { name: 'compost', version: 'v1', state: 'active' },
      { name: 'mulch', version: 'v2', state: 'active' },
      { name: 'rows', version: 'other', state: 'active' },
      { name: 'beds', version: 'v5', state: 'active' },
    ],
  );

  expect(mismatches).toStrictEqual([
    { what: 'skill mulch', detail: 'expected version v2 retired, found version v2 active' },
    { what: 'skill hedges', detail: 'expected version v3 active, found no row' },
    { what: 'skill rows', detail: 'expected version v4 active, found version other active' },
    { what: 'skill beds', detail: 'the staged store holds a skill v1 did not write' },
  ]);
});
