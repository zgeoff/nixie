import { TAP_LIMITS } from '@heynixie/screen-page';

const MINUTE_MS = 60_000;

// Whether a region may send another tap now, given the times of those it sent. The rest are dropped.
export function canSendTap(sentAtMs: readonly number[], nowMs: number): boolean {
  const recent = sentAtMs.filter((atMs) => nowMs - atMs < MINUTE_MS);
  const last = recent.at(-1);

  return (
    recent.length < TAP_LIMITS.perMinute &&
    (last === undefined || nowMs - last >= TAP_LIMITS.everyMs)
  );
}
