import { expect, test } from 'bun:test';
import { collectDataKeys } from './collect-data-keys.ts';
import type { StoryPart } from './types.ts';

test('it gives a feature the paths of each of its parts', () => {
  const part = { write: () => Promise.resolve(), reads: [] };

  const parts: readonly StoryPart[] = [
    { ...part, feature: 'beds', dataKeys: ['payload.byRow'] },
    { ...part, feature: 'beds', name: 'bed-times', dataKeys: ['payload.byDay'] },
    { ...part, feature: 'tools' },
  ];

  expect([...collectDataKeys(parts)]).toStrictEqual([
    ['beds', ['payload.byRow', 'payload.byDay']],
    ['tools', []],
  ]);
});
