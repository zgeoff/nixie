import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

// The body the owner approves waits in the record's erasable `body` field, so a job's name and
// its accounts leave no plain column.
export const taskRulesProposedCodec = defineRecordCodec(
  'rules.task_rules_proposed',
  z.object({
    proposalID: z.string(),
    shortID: z.string(),
    taskID: z.string(),

    // the hash of the body, which is the row's action hash
    proposalHash: z.string(),
    authorityHash: z.string(),
    riskClass: z.enum(['always_ask', 'lifting']),
  }),
);
