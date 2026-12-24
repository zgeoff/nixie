import type { SubjectRef, WriteTransaction } from '../core-tier/types.ts';
import type { ActDeps } from './types.ts';

interface WrittenRequest {
  // The log's newest event as the action's work began.
  readonly headSeq: number;

  // What the action appended to, and what its events copy.
  readonly touched: readonly SubjectRef[];
}

const BATCH = 100;

// The touched subjects that the action itself wrote an event about, without those it only copied.
export async function readWrittenSubjects(
  deps: ActDeps,
  tx: WriteTransaction,
  request: WrittenRequest,
): Promise<readonly SubjectRef[]> {
  const written = new Set<string>();

  let afterSeq: number | null = request.touched.length === 0 ? null : request.headSeq;

  while (afterSeq !== null) {
    const events = await deps.context.log.read(tx, { afterSeq, limit: BATCH });

    for (const event of events) {
      written.add(toKey(event.subject));
    }

    afterSeq = events.at(-1)?.seq ?? null;
  }

  return request.touched.filter((subject) => written.has(toKey(subject)));
}

function toKey(subject: SubjectRef): string {
  return JSON.stringify([subject.type, subject.id]);
}
