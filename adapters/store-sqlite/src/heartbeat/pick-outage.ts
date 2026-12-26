import type { Outage } from '@heynixie/agent';

// The outage from the last time nixie wrote that it was alive until now. A stop of noticeMs or less,
// such as an upgrade, is no news. Text that holds no time, such as one a power cut left half written,
// tells of none.
export function pickOutage(
  aliveText: string | undefined,
  nowMs: number,
  noticeMs: number,
): Outage | null {
  if (aliveText === undefined || !/^\d+$/u.test(aliveText)) {
    return null;
  }

  const fromMs = Number(aliveText);

  return nowMs - fromMs > noticeMs ? { fromMs, toMs: nowMs } : null;
}
