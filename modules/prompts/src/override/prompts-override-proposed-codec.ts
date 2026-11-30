import { defineRecordCodec } from '@heynixie/log/records';
import { promptProposalSchema } from '../prompt/prompt-proposal-schema';

export const promptsOverrideProposedCodec = defineRecordCodec(
  'prompts.override_proposed',
  promptProposalSchema,
);
