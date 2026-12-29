import { expect, test } from 'bun:test';
import { buildPromptRegistry } from './build-prompt-registry.ts';
import { collectAcceptedPaths } from './collect-accepted-paths.ts';

test("it accepts the prompt's own paths and no part in its first part", () => {
  expect(collectAcceptedPaths(buildPromptRegistry({}).session, 'persona')).toStrictEqual([
    'persona',
    'owner.name',
  ]);
});

test('it accepts each earlier part in a later part', () => {
  expect(
    collectAcceptedPaths(
      buildPromptRegistry({
        placements: {
          placementSeed: { text: 'Seeds.', features: ['seeds'] },
          placementTool: { text: 'Tools.', features: ['shed'] },
        },
      }).session,
      'safety',
    ),
  ).toStrictEqual([
    'persona',
    'owner.name',
    'parts.persona',
    'parts.conversation',
    'parts.placementSeed',
    'parts.placementTool',
    'parts.placement',
    'parts.output',
    'parts.safetyDelivered',
  ]);
});
