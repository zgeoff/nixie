import type { JsonValue, WriteTx } from '@heynixie/kernel';
import { RULE_KINDS, RULE_SUBJECT_TYPE } from '../constants.ts';
import { readThreadRow } from '../state/read-thread-row.ts';
import type { NewWakeRule, SetWakeRule, ThreadsScope } from '../types.ts';
import { readLiveRules } from './read-live-rules.ts';

// Sets a rule, or gives the same rule its new times.
export async function writeRuleSet(
  tx: WriteTx<ThreadsScope>,
  source: string,
  rule: NewWakeRule<JsonValue>,
): Promise<SetWakeRule> {
  const thread = await readThreadRow(tx, rule.threadID);

  if (thread === null || thread.state === 'ended') {
    return { kind: 'no-thread' };
  }

  const live = await readLiveRules(tx, source);

  const same = live.find(
    (entry) =>
      entry.threadID === rule.threadID &&
      JSON.stringify(entry.match) === JSON.stringify(rule.match),
  );

  const subject =
    same === undefined
      ? tx.newSubject(RULE_SUBJECT_TYPE)
      : ({ type: RULE_SUBJECT_TYPE, id: same.ruleID } as const);

  await tx.append({
    kind: RULE_KINDS.set,
    subject,
    clear: {
      source,
      threadID: rule.threadID,
      sinceMs: rule.sinceMs,
      untilMs: rule.untilMs,
      windowMs: rule.windowMs,
    },
    payload: { match: rule.match },
  });

  return { kind: same === undefined ? 'set' : 'replaced', ruleID: subject.id };
}
