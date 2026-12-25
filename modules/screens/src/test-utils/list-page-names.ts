import type { Scene } from '@heynixie/screen-page';

// The name of the instance in each region, or null for a blank one.
export function listPageNames(scene: Scene): readonly (string | null)[] {
  return (scene.layout?.regions ?? []).map((region) => region.page?.name ?? null);
}
