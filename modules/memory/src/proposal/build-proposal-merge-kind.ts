import type { Log } from '@heynixie/log/records';
import type { ProposalTables } from '@heynixie/proposals';
import type { EventKind, NotedEvent } from '@heynixie/sessions/events';
import type { TurnNoteRange } from '@heynixie/sessions/turn';
import { capitalizeFirst } from '@heynixie/wire/text';
import type { MemoryTables, ProposalOrigin } from '../types';

export interface ProposalMergeEvent {
  readonly proposalID: string;
  readonly shortID: string;
  readonly origin: ProposalOrigin;
}

const proposerWords: Readonly<Record<Exclude<ProposalOrigin, 'owner'>, string>> = {
  conversation: 'Another conversation turn',
  task: 'A task',
};

export function buildProposalMergeKind(log: Pick<Log, 'writer'>): EventKind<ProposalMergeEvent> {
  return {
    name: 'memory_merge',
    read: async (range) => {
      const rows = await readOutsideMerges(log, range);

      return rows.map((row): NotedEvent<ProposalMergeEvent> => ({
        sequence: row.sequence,
        at: row.recorded_at,
        detail: { proposalID: row.proposal_id, shortID: row.short_id, origin: row.origin },
      }));
    },
    render: (detail, settings) => {
      const owner = settings.ownerName;

      const proposer =
        detail.origin === 'owner' ? capitalizeFirst(owner) : proposerWords[detail.origin];

      return `${proposer} proposed the same memory again; it merged into your pending memory proposal ${detail.shortID}, which still waits for ${owner}'s review.`;
    },
  };
}

interface MergeRow {
  readonly proposal_id: string;
  readonly short_id: string;
  readonly origin: ProposalOrigin;
  readonly sequence: number;
  readonly recorded_at: number;
}

function readOutsideMerges(
  log: Pick<Log, 'writer'>,
  range: TurnNoteRange,
): Promise<readonly MergeRow[]> {
  return log.writer.db
    .$extendTables<MemoryTables & ProposalTables>()
    .selectFrom('memory_proposal_merges')
    .innerJoin(
      'memory_proposals',
      'memory_proposals.proposal_id',
      'memory_proposal_merges.proposal_id',
    )
    .innerJoin('proposals', 'proposals.proposal_id', 'memory_proposals.proposal_id')
    .select([
      'proposals.short_id',
      'memory_proposal_merges.proposal_id',
      'memory_proposal_merges.origin',
      'memory_proposal_merges.sequence',
      'memory_proposal_merges.recorded_at',
    ])
    .where('memory_proposal_merges.sequence', '>', range.after)
    .where('memory_proposal_merges.sequence', '<=', range.through)
    .where('memory_proposals.origin', '=', 'conversation')
    .where('proposals.state', 'in', ['pending', 'deferred'])
    .where('memory_proposal_merges.origin', '!=', 'conversation')
    .orderBy('memory_proposal_merges.sequence')
    .execute();
}
