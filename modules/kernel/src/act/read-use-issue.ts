import type { WriteTransaction } from '../core-tier/types.ts';
import type { ActDeps } from './types.ts';

interface UseRequest {
  readonly operation: string;

  // The log's newest event as the action's work began.
  readonly headSeq: number;

  // The IDs of the events of the kinds that the operation names, or the port that appended them.
  readonly recorded: ReadonlySet<string>;
}

const BATCH = 100;

// Says what is wrong when an action that said it changes nothing appended something, or null. It
// reads the log and not a list of appends, so a forget, a hold and a stop count too.
export async function readUseIssue(
  deps: ActDeps,
  tx: WriteTransaction,
  request: UseRequest,
): Promise<string | null> {
  const headSeq = await deps.context.log.readHeadSeq(tx);

  let afterSeq = request.headSeq;

  while (afterSeq < headSeq) {
    const events = await deps.context.log.read(tx, { afterSeq, limit: BATCH });

    const stray = events.find((event) => !request.recorded.has(event.eventID));
    const last = events.at(-1);

    if (stray !== undefined || last === undefined) {
      return `${request.operation} changed data, but its impact says it changes none`;
    }

    afterSeq = last.seq;
  }

  return null;
}
