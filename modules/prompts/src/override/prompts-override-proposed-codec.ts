import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';
import { promptProposalSchema } from '../prompt/prompt-proposal-schema';

export const promptsOverrideProposedCodec = defineRecordCodec(
  'prompts.override_proposed',
  promptProposalSchema.extend({
    // set on an override that the rules allowed, which asks nobody and so opens no proposal
    isAllowedByRule: z.literal(true).exactOptional(),
  }),
);
