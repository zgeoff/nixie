import { defineRecordCodec } from '@heynixie/log/records';
import { ruleProposalSchema } from '../utils/rule-proposal-schema';

export const rulesChangeProposedCodec = defineRecordCodec(
  'rules.change_proposed',
  ruleProposalSchema,
);
