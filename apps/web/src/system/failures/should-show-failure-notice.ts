import type { OutputOf } from '@heynixie/contract';

type FailingEntry = OutputOf<'kernel.status'>['failing'][number];

// Most failures clear on a later try, so every page says so only once one has lasted this long.
const NOTICE_AFTER_MS = 10 * 60_000;

// Nothing tries again what waits for a restart or a start's rebuild, or what nixie calls once, so
// that shows at once.
export function shouldShowFailureNotice(
  failing: readonly Pick<
    FailingEntry,
    'sinceMs' | 'untilRestart' | 'needsRebuild' | 'notRetried'
  >[],
  nowMs: number,
): boolean {
  return failing.some(
    (entry) =>
      entry.untilRestart === true ||
      entry.needsRebuild === true ||
      entry.notRetried === true ||
      nowMs - entry.sinceMs >= NOTICE_AFTER_MS,
  );
}
