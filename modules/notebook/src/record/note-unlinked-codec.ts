import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';
import { linkTargetSchema, linkTypeSchema } from './link-target-schema';

export const noteUnlinkedCodec = defineRecordCodec(
  'notebook.unlinked',
  z.object({
    from: z.string(),
    item: z.int().positive().exactOptional(),
    to: linkTargetSchema,
    type: linkTypeSchema,
  }),
);
