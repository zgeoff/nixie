export interface FittingRule {
  readonly ruleID: string;
  readonly threadID: string;
  readonly windowMs: number;
  readonly lastWakeAtMs: number | null;
}

export interface PickedWake {
  readonly threadID: string;
  readonly ruleIDs: readonly string[];
  readonly wake: { readonly atMs: number };
}

// One wake for each thread: at once when a rule of it is ready, and otherwise when the first one is.
export function pickWakes(fitting: readonly FittingRule[], nowMs: number): PickedWake[] {
  const threadIDs = [...new Set(fitting.map((rule) => rule.threadID))];

  return threadIDs.map((threadID) => {
    const own = fitting.filter((rule) => rule.threadID === threadID);

    return {
      threadID,
      ruleIDs: own.map((rule) => rule.ruleID),
      wake: { atMs: Math.min(...own.map((rule) => pickReadyAtMs(rule, nowMs))) },
    };
  });
}

function pickReadyAtMs(rule: FittingRule, nowMs: number): number {
  const lastMs = rule.lastWakeAtMs;

  if (lastMs === null) {
    return nowMs;
  }

  // A wake already waits, so this news joins it.
  return lastMs > nowMs ? lastMs : Math.max(nowMs, lastMs + rule.windowMs);
}
