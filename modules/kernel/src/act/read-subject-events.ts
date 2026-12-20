import type { EventEnvelope, EventLog, ReadTransaction, SubjectRef } from '../core-tier/types.ts';

const PAGE = 100;

// Every event of the subject in seq order, the log's own records of its erasures included.
export async function readSubjectEvents(
  log: EventLog,
  tx: ReadTransaction,
  subject: SubjectRef,
): Promise<readonly EventEnvelope[]> {
  const events: EventEnvelope[] = [];

  for (let afterSeq = 0, isLast = false; !isLast;) {
    const page = await log.read(tx, { subject, afterSeq, limit: PAGE });

    events.push(...page);

    afterSeq = page.at(-1)?.seq ?? afterSeq;
    isLast = page.length < PAGE;
  }

  return events;
}
