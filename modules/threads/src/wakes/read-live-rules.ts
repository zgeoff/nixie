import type { JsonValue, ReadTx } from '@heynixie/kernel';
import type { ThreadsScope, WakeRule } from '../types.ts';

export interface LiveRule extends WakeRule<JsonValue> {
  readonly lastWakeAtMs: number | null;
}

// The rules of one source that haven't run out, oldest first, with what each matches.
export async function readLiveRules(
  tx: ReadTx<ThreadsScope>,
  source: string,
): Promise<readonly LiveRule[]> {
  const rows = await tx.db
    .selectFrom('threads_rules')
    .selectAll()
    .where('source', '=', source)
    .where((eb) => eb.or([eb('until_ms', 'is', null), eb('until_ms', '>', tx.nowMs)]))
    .orderBy('since_ms')
    .orderBy('rule_id')
    .execute();

  const payloads = await tx.readPayloads(rows.map((row) => row.event_id));

  return rows.flatMap((row) => {
    const payload = payloads.get(row.event_id);

    if (payload?.kind === 'damaged') {
      throw new Error(`the wake rule ${row.rule_id} could not be opened: ${payload.detail}`);
    }

    return payload?.kind === 'present'
      ? [
          {
            ruleID: row.rule_id,
            match: payload.payload['match'] ?? null,
            threadID: row.thread_id,
            sinceMs: row.since_ms,
            untilMs: row.until_ms,
            windowMs: row.window_ms,
            lastWakeAtMs: row.last_wake_at_ms,
          },
        ]
      : [];
  });
}
