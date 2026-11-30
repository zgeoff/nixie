import { withWriteTransaction } from '@heynixie/log/records';
import { proposalsSeenCodec } from '../records/proposals-seen-codec';
import { readProposal } from '../rows/read-proposal';
import type { ProposalCoreDeps } from './types';

export type ProposalSeen = 'recorded' | 'kept' | 'not_found';

// Keeps the first time a card stayed on the user's screen. A later sighting, and a sighting of a
// closed row, write nothing, and the read happens in the write transaction so 2 devices that report
// at once leave one record.
export function writeProposalSeen(
  deps: ProposalCoreDeps,
  proposalID: string,
): Promise<ProposalSeen> {
  return withWriteTransaction(deps.log.writer, async (tx) => {
    const row = await readProposal(tx, proposalID);

    if (row === null) {
      return 'not_found';
    }

    if (row.firstSeenAt !== null || (row.state !== 'pending' && row.state !== 'deferred')) {
      return 'kept';
    }

    await deps.writeThreadRecord(tx, {
      kind: proposalsSeenCodec.kind,
      definitions: deps.definitions(),
      ...(row.thread === null ? {} : { thread: row.thread }),
      payload: proposalsSeenCodec.encode({
        proposalID: row.id,
        shortID: row.shortID,
        seenAt: deps.clock.now(),
      }),
    });

    return 'recorded';
  });
}
