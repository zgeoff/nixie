import type { EventEnvelope, EventLog, ReadTransaction } from '../core-tier/types.ts';

// Every event the log holds after the seq, in seq order.
export async function readEventsAfter(
  log: EventLog,
  tx: ReadTransaction,
  afterSeq: number,
): Promise<readonly EventEnvelope[]> {
  const events: EventEnvelope[] = [];

  let page = await log.read(tx, { afterSeq });

  while (page.length > 0) {
    events.push(...page);

    page = await log.read(tx, { afterSeq: page.at(-1)?.seq ?? afterSeq });
  }

  return events;
}
