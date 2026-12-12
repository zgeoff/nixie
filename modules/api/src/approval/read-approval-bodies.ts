import type { ProposalBody, ProposalCoreDeps, SharedProposal } from '@heynixie/proposals';

// The body of each row, by the kind that owns it. A row whose kind has no handler has no entry,
// and a row whose body is gone maps to null.
export async function readApprovalBodies(
  deps: ProposalCoreDeps,
  rows: readonly SharedProposal[],
): Promise<ReadonlyMap<string, ProposalBody | null>> {
  const bodies = new Map<string, ProposalBody | null>();

  for (const [family, handler] of deps.handlers) {
    const own = rows.filter((row) => row.family === family);

    for (const [id, body] of await handler.readBodies(deps.log.writer.db, own)) {
      bodies.set(id, body);
    }
  }

  return bodies;
}
