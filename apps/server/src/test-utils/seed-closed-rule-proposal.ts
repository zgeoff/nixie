import { withWriteTransaction } from '@heynixie/log/records';
import type { Writer } from '@heynixie/log/storage';
import { sql } from 'kysely';

// Marks a rule proposal as closed by its hash, as the log held it before a log reset.
export async function seedClosedRuleProposal(writer: Writer, proposalHash: string): Promise<void> {
  await withWriteTransaction(writer, async (tx) => {
    await sql`insert into closed_rule_proposals (proposal_hash) values (${proposalHash})`.execute(
      tx,
    );
  });
}
