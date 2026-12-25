import type { Scene, SceneBlock } from '@heynixie/screen-page';

export type Surface =
  | { readonly kind: 'layout' }
  | { readonly kind: 'blocks'; readonly blocks: readonly SceneBlock[] };

// What covers the screen: a show, or the layout, or the idle scene while every region is
// blank. A background alone makes a region visible.
export function pickSurface(scene: Pick<Scene, 'show' | 'layout' | 'idle'>): Surface {
  if (scene.show !== null) {
    return { kind: 'blocks', blocks: [scene.show.block] };
  }

  const isVisible = (scene.layout?.regions ?? []).some(
    (region) => region.page !== null || region.background !== null,
  );

  return isVisible ? { kind: 'layout' } : { kind: 'blocks', blocks: scene.idle };
}
