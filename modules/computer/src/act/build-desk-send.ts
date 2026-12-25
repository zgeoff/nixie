import { DESKTOP_SUBJECT_TYPE } from '../constants.ts';

interface DeskIntent {
  readonly desktopID: string;
}

// Everything that goes to the desktop goes through its one lane, whichever feature sends it, so one
// act runs at a time, and nothing repeats one. A refusal ends it at once. The caller waits past the
// limit, so it hears that no answer came.
export function buildDeskSend(timeLimitMs: number, waitMs: number) {
  return {
    retry: { kind: 'never' },
    tries: () => 1,
    whenUnknown: 'fail',
    timeLimitMs,
    waitMs,
    lane: (intent: DeskIntent) => ({
      name: { type: DESKTOP_SUBJECT_TYPE, id: intent.desktopID },
      atOnce: 1,
    }),
  } as const;
}
