import type { LoopOptions } from '@heynixie/agent';
import { toExactOptional } from '@zgeoff/std';
import type { NixieEnvSettings } from '../types.ts';

const DEFAULT_THRESHOLD = 0.8;

export type PickedLoop =
  | { readonly kind: 'picked'; readonly loop: LoopOptions }
  | { readonly kind: 'invalid'; readonly issue: string };

// What the settings change of how the agent's turns work. A setting left out stays out.
export function pickLoopSettings(settings: NixieEnvSettings): PickedLoop {
  const compactionThreshold = settings.NIXIE_COMPACTION_THRESHOLD;
  const headsUp = settings.NIXIE_COMPACTION_HEADS_UP ?? pickHeadsUp(compactionThreshold);
  const threshold = compactionThreshold ?? DEFAULT_THRESHOLD;

  if (headsUp !== undefined && headsUp >= threshold) {
    return {
      kind: 'invalid',
      issue: `NIXIE_COMPACTION_HEADS_UP must be below NIXIE_COMPACTION_THRESHOLD, which is ${String(threshold)}`,
    };
  }

  return {
    kind: 'picked',
    loop: toExactOptional({
      compactionThreshold,
      compactionFailureLimit: settings.NIXIE_COMPACTION_FAILURE_LIMIT,
      headsUp,
      summaryTokens: settings.NIXIE_COMPACTION_SUMMARY_TOKENS,
      recentTokens: settings.NIXIE_COMPACTION_RECENT_TOKENS,
      maxRequestsPerTurn: settings.NIXIE_MODEL_CALLS_PER_TURN,
      unansweredLimit: settings.NIXIE_UNANSWERED_REQUESTS,
    }),
  };
}

const DEFAULT_HEADS_UP = 0.7;

// The usual heads-up would never come before a threshold as low as it.
function pickHeadsUp(threshold: number | undefined): number | undefined {
  return threshold === undefined || threshold > DEFAULT_HEADS_UP ? undefined : threshold * (7 / 8);
}
