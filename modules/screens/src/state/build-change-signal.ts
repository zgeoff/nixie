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

// the log's record of each forget, under the subject that was forgotten
const ERASED_KIND = 'events.erased';

// Tells the open screens of each commit, and of each forget, that may change what one of them shows. A
// forgotten file takes the pages that hold a copy off the screen until they load again without it.
export function buildChangeSignal(
  live: Pick<LiveScreens, 'addForgottenFile' | 'notify'>,
): MemoryProjection {
  return {
    name: 'changes',
    kinds: [
      ...Object.values(SCREEN_KINDS).filter((kind) => kind !== SCREEN_KINDS.tapped),
      ...Object.values(LAYOUT_KINDS),
      ...Object.values(INSTANCE_KINDS),
      PUBLISHED_KIND,
      `${WIDGET_KIND_PREFIX}written`,
      ERASED_KIND,
    ],
    apply: (event) => {
      if (event.kind === ERASED_KIND && event.subject.type === FILE_SUBJECT_TYPE) {
        live.addForgottenFile(event.subject.id);
      }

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
