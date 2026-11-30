import type { Projection } from '@heynixie/log/records';
import { actionAnsweredCodec } from '@heynixie/policy/action';
import type { DefinitionsTables } from '../types';

// One row per approved or declined answer to a no_rule ask. Always allow, a lapse and a
// withdrawal leave no row.
export const suggestedRuleAnswersProjection: Projection = {
  table: 'suggested_rule_answers',
  keyColumn: 'proposal_id',
  fold: async (tx, record) => {
    if (record.kind !== actionAnsweredCodec.kind) {
      return [];
    }

    const answered = actionAnsweredCodec.decode(record.payload);

    if (answered.groupHash === undefined) {
      return [];
    }

    await tx
      .$extendTables<DefinitionsTables>()
      .insertInto('suggested_rule_answers')
      .values({
        proposal_id: answered.proposalID,
        group_hash: answered.groupHash,
        answer: answered.answer,
        answered_at: record.recordedAt.getTime(),
        answered_sequence: record.sequence,
      })
      .onConflict((conflict) => conflict.doNothing())
      .execute();

    return [answered.proposalID];
  },
};
