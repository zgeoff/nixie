import type { Outage } from '@heynixie/agent';

// v1's default for server.outage_notice_minutes. A shorter stop, such as an upgrade, is no news.
const MIN_OUTAGE_MS = 10 * 60_000;

// The outage from the last time nixie wrote that it was alive until now. Text that holds no time, such
// as one a power cut left half written, tells of none.
export function pickOutage(aliveText: string | undefined, nowMs: number): Outage | null {
  if (aliveText === undefined || !/^\d+$/u.test(aliveText)) {
    return null;
  }

  const fromMs = Number(aliveText);

  return nowMs - fromMs > MIN_OUTAGE_MS ? { fromMs, toMs: nowMs } : null;
}
