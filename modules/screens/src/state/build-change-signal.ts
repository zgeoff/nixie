import { ERASED_KIND } from '@heynixie/events';
import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import type { MemoryProjection } from '@heynixie/kernel';
import {
  INSTANCE_KINDS,
  LAYOUT_KINDS,
  PUBLISHED_KIND,
  SCREEN_KINDS,
  WIDGET_KIND_PREFIX,
} from '../constants.ts';
import type { LiveScreens } from '../live/types.ts';
import type { Tickets } from '../serve/create-tickets.ts';

export function buildChangeSignal(
  live: Pick<LiveScreens, 'notify'>,
  tickets: Pick<Tickets, 'removeFile'>,
): MemoryProjection {
  return {
    name: 'changes',
    kinds: [
      ...Object.values(SCREEN_KINDS).filter((kind) => kind !== SCREEN_KINDS.tapped),
      ...Object.values(LAYOUT_KINDS),
      ...Object.values(INSTANCE_KINDS),
      PUBLISHED_KIND,
      ERASED_KIND,
      `${WIDGET_KIND_PREFIX}written`,
    ],
    apply: (event) => {
      if (
        event.kind !== ERASED_KIND ||
        (event.subject.type === FILE_SUBJECT_TYPE && tickets.removeFile(event.subject.id))
      ) {
        live.notify();
      }
    },
    forget: () => {
      live.notify();
    },
    clear: () => {
      live.notify();
    },
  };
}
