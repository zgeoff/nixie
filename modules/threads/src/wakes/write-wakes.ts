import type { JsonValue, WriteTx } from '@heynixie/kernel';
import { RULE_KINDS, RULE_SUBJECT_TYPE } from '../constants.ts';
import type { News, ThreadsScope } from '../types.ts';
import { pickWakes } from './pick-wakes.ts';
import type { PickedWake } from './pick-wakes.ts';
import { readLiveRules } from './read-live-rules.ts';

// Finds the threads that one piece of news is for, and keeps when each rule wakes.
export async function writeWakes(
  tx: WriteTx<ThreadsScope>,
  source: string,
  news: News<JsonValue>,
): Promise<readonly PickedWake[]> {
  const live = await readLiveRules(tx, source);

  const fitting = live.filter((rule) => news.atMs >= rule.sinceMs && news.fits(rule.match));
  const wakes = pickWakes(fitting, tx.nowMs);

  for (const rule of fitting) {
    const atMs = wakes.find((wake) => wake.threadID === rule.threadID)?.wake.atMs;

    if (atMs !== undefined && atMs !== rule.lastWakeAtMs) {
      await tx.append({
        kind: RULE_KINDS.woke,
        subject: { type: RULE_SUBJECT_TYPE, id: rule.ruleID },
        clear: { atMs },
      });
    }
  }

  return wakes;
}
