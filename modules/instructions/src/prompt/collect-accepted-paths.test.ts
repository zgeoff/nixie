import { expect, test } from 'bun:test';
import { buildPromptRegistry } from './build-prompt-registry.ts';
import { collectAcceptedPaths } from './collect-accepted-paths.ts';

test("it accepts the prompt's own paths and no part in its first part", () => {
  expect(collectAcceptedPaths(buildPromptRegistry({}).shared, 'explanation')).toStrictEqual([
    'owner.name',
  ]);
});

test('it accepts each earlier part in a later part', () => {
  const shape = {
    paths: ['persona', 'bed.name'],
    parts: {
      front: { text: 'Sow.' },
      back: { text: 'Water.' },
      safety: { text: 'Wash your hands.' },
      end: { text: 'Done.' },
    },
    template: '{{ parts.front }}',
  };

  expect(collectAcceptedPaths(shape, 'safety')).toStrictEqual([
    'persona',
    'bed.name',
    'parts.front',
    'parts.back',
  ]);
});
