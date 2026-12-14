import { z } from 'zod';
import { promptTargets } from './prompt-ids';

export const promptPartFileSchema = z.object({ path: z.string(), text: z.string() });

export const promptProposalSchema = z.object({
  proposalID: z.string(),
  promptID: z.enum(promptTargets),
  proposalHash: z.string(),

  source: z
    .object({
      hash: z.string().nullable(),
      revision: z.string().nullable(),
      number: z.number().nullable(),
    })
    .exactOptional(),
  baseHash: z.string().nullable(),
  entry: z.record(z.string(), z.string()),
  files: promptPartFileSchema.array(),
  reason: z.string(),

  provenance: z.object({ runID: z.string(), callID: z.string(), profile: z.string() }),
});
