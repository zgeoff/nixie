import type { Projection } from '@heynixie/log/records';
import { sql } from 'kysely';
import { z } from 'zod';

// The proposals projection as the release before folded skill records: no same-thing key, no
// approval ID, and no prompt row. A proposal lapses after the given time.
export function seedLegacySkillProjection(lapseMs: number): Projection {
  return {
    table: 'proposals',
    keyColumn: 'proposal_id',
    fold: async (tx, record) => {
      const payload = record.payload;
      const proposalID = z.string().parse(payload['proposalID']);

      if (record.kind === 'skills.write_proposed') {
        await sql`insert into proposals (
            proposal_id, short_id, family, kind, risk_class, action_hash, rule_hash, cause, task_id,
            thread, created_sequence, created_at, lapses_at, deadline_at, state
          ) values (
            ${proposalID}, ${proposalID}, 'skill', 'internal_change', 'routine',
            ${z.string().parse(payload['skillHash'])}, null, 'skill_write', null, ${record.thread},
            ${record.sequence}, ${record.recordedAt.getTime()},
            ${record.recordedAt.getTime() + lapseMs}, null, 'pending'
          )`.execute(tx);

        return [proposalID];
      }

      const states: Readonly<Record<string, string | undefined>> = {
        'skills.write_approved': 'approved',
        'skills.write_rejected': 'declined',
        'skills.write_lapsed': 'lapsed',
      };

      const state = states[record.kind];

      if (state === undefined) {
        return [];
      }

      await sql`update proposals set state = ${state},
        answered_by = ${typeof payload['identityID'] === 'string' ? payload['identityID'] : null}
        where proposal_id = ${proposalID} and state = 'pending'`.execute(tx);

      return [proposalID];
    },
  };
}
