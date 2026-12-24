import { DESKTOP_SUBJECT_TYPE } from '../constants.ts';
import type { ActIntent } from './act-intent.ts';

const DESKTOP_LANE = 'desktop';

// Everything that goes to the desktop goes through one lane, so one act runs at a time, and nothing
// repeats one. The caller waits past the limit, so it hears that no answer came.
export function buildDeskSend(timeLimitMs: number, waitMs: number) {
  return {
    retry: { kind: 'never' },
    whenUnknown: 'fail',
    timeLimitMs,
    waitMs,
    lane: (intent: Pick<ActIntent, 'desktopID'>) => ({
      name:
        intent.desktopID === null
          ? DESKTOP_LANE
          : { type: DESKTOP_SUBJECT_TYPE, id: intent.desktopID },
      atOnce: 1,
    }),
  } as const;
}
