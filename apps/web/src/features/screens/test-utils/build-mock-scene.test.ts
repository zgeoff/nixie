import { expect, test } from 'bun:test';
import { screenMessage } from '@heynixie/screen-page';
import { buildMockScene, buildMockScenePage, buildMockSceneRegion } from './build-mock-scene.ts';

test('#buildMockScene builds a scene that a page takes, with the changes it is given', () => {
  const region = buildMockSceneRegion({ page: buildMockScenePage({ name: 'Moss' }) });
  const scene = buildMockScene({ layout: { columns: ['1fr'], rows: ['1fr'], regions: [region] } });

  expect(screenMessage.parse({ kind: 'scene', scene })).toStrictEqual({ kind: 'scene', scene });
});
