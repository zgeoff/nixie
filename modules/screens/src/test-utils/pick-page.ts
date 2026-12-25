import type { Scene, ScenePage } from '@heynixie/screen-page';
import invariant from 'tiny-invariant';

// The page of the first region that has one, which throws when the scene has none.
export function pickPage(scene: Scene): ScenePage {
  const [page] = (scene.layout?.regions ?? []).flatMap((region) => region.page ?? []);

  invariant(page !== undefined, 'the scene has a page');

  return page;
}
