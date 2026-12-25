import { refuse } from '@heynixie/kernel';
import type { WiredRead } from '@heynixie/kernel';
import { MESSAGE_TYPE } from '../constants.ts';
import type { EdgeRef } from '../inputs/constants.ts';
import type { Refused } from '../reads/read-changeable-moment.ts';
import type { MomentOptions, Stretch } from '../types.ts';

export type ResolvedStretch = { readonly kind: 'stretch'; readonly stretch: Stretch } | Refused;

type EdgeReads = Pick<MomentOptions, 'readRecord' | 'readToolUses'>;

export interface NamedStretch {
  readonly threadID: string;
  readonly first: EdgeRef;
  readonly last: EdgeRef;
}

// Turns the two edges into places in the log once. Whoever keeps the stretch uses those places, so
// what was checked is what is kept.
export async function resolveStretch(
  wired: WiredRead,
  reads: EdgeReads,
  named: NamedStretch,
): Promise<ResolvedStretch> {
  const firstSeq = await readEdgeSeq(wired, reads, named.threadID, named.first);
  const lastSeq = await readEdgeSeq(wired, reads, named.threadID, named.last);

  if (firstSeq === null || lastSeq === null) {
    return refuse({ kind: 'not-on-your-thread' });
  }

  return lastSeq < firstSeq
    ? refuse({ kind: 'wrong-order' })
    : { kind: 'stretch', stretch: { threadID: named.threadID, firstSeq, lastSeq } };
}

// The place of a message or a tool use on the thread, or null when the thread has no such one.
export async function readEdgeSeq(
  wired: WiredRead,
  reads: EdgeReads,
  threadID: string,
  edge: EdgeRef,
): Promise<number | null> {
  if (edge.type === MESSAGE_TYPE) {
    const [message] = await reads.readRecord(wired, threadID, { messageID: edge.id, limit: 1 });

    return message?.seq ?? null;
  }

  const read = await reads.readToolUses(wired, { threadID, limit: 1, actionID: edge.id });

  return read.calls[0]?.seq ?? null;
}
