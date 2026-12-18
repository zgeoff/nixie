import type { JsonValue, WriteTx } from '@heynixie/kernel';
import { RULE_SUBJECT_TYPE, WAKE_KINDS } from '../constants.ts';
import type { News, WakesScope } from '../types.ts';
import { pickWakes } from './pick-wakes.ts';
import type { PickedWake } from './pick-wakes.ts';
import { readLiveRules } from './read-live-rules.ts';
import type { LiveRule } from './read-live-rules.ts';
import { writeRuleEnded } from './write-rule-ended.ts';
import type { ReadThread } from './write-rule-set.ts';

// Finds the threads that one piece of news is for, and keeps when each rule wakes. A rule whose
// thread has ended ends here.
export async function writeWakes(
  tx: WriteTx<WakesScope>,
  readThread: ReadThread,
  source: string,
  news: News<JsonValue>,
): Promise<readonly PickedWake[]> {
  const live = await readLiveRules(tx, source);

  const fitting: LiveRule[] = [];

  for (const rule of live) {
    if (news.atMs < rule.sinceMs || !news.fits(rule.match)) {
      continue;
    }

    const thread = await readThread(tx, rule.threadID);

    if (thread === null || thread.state === 'ended') {
      await writeRuleEnded(tx, rule.ruleID, 'thread-ended');
    } else {
      fitting.push(rule);
    }
  }

  const wakes = pickWakes(fitting, tx.nowMs);

  for (const rule of fitting) {
    const atMs = wakes.find((wake) => wake.threadID === rule.threadID)?.wake.atMs;

    if (atMs !== undefined && atMs !== rule.lastWakeAtMs) {
      await tx.append({
        kind: WAKE_KINDS.woke,
        subject: { type: RULE_SUBJECT_TYPE, id: rule.ruleID },
        clear: { atMs },
      });
    }
  }

  return wakes;
}
