import type { MemoryProjection } from '@heynixie/kernel';
import {
  INSTANCE_KINDS,
  LAYOUT_KINDS,
  PUBLISHED_KIND,
  SCREEN_KINDS,
  WIDGET_KIND_PREFIX,
} from '../constants.ts';
import type { LiveScreens } from '../live/types.ts';

export function buildChangeSignal(live: Pick<LiveScreens, 'notify'>): MemoryProjection {
  return {
    name: 'changes',
    kinds: [
      ...Object.values(SCREEN_KINDS).filter((kind) => kind !== SCREEN_KINDS.tapped),
      ...Object.values(LAYOUT_KINDS),
      ...Object.values(INSTANCE_KINDS),
      PUBLISHED_KIND,
      `${WIDGET_KIND_PREFIX}written`,
    ],
    apply: () => {
      live.notify();
    },
    forget: () => {
      live.notify();
    },
    clear: () => {
      live.notify();
    },
  };
}
