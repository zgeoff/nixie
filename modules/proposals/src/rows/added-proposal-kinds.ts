import type { ProposalRecordMapper } from './proposal-change';
import type { ProposalFamily } from './proposal-tables';

// A kind of proposal that a feature adds: the family it settles under, how a message names it, and
// how its records fold into the shared row. The feature fills the list; the proposals module names
// none.
export interface AddedProposalKind {
  readonly family: ProposalFamily;

  // how an inbox note names a proposal of the family, such as "memory proposal"
  readonly label: string;
  readonly mapRecord: ProposalRecordMapper;
}

let added: readonly AddedProposalKind[] = [];

// The server sets the list at the start of each server, before any part starts. A feature that is
// off adds none.
export const addedProposalKinds = {
  set: (kinds: readonly AddedProposalKind[]): void => {
    added = kinds;
  },
  list: (): readonly AddedProposalKind[] => added,
  findLabel: (family: ProposalFamily): string | null =>
    added.find((kind) => kind.family === family)?.label ?? null,
};
