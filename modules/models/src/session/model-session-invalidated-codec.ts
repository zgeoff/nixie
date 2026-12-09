import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';
import { sessionCleanupCauseShape } from './session-cleanup-cause-shape';

export const modelSessionInvalidatedCodec = defineRecordCodec(
  'model.session_invalidated',
  z.object({
    ...sessionCleanupCauseShape,

    // What wrote the invalidation, when no forget did: task_end for the removal of an ended task's
    // keys, and transcript for the invalidation of every live transcript. A forget writes none.
    scope: z.enum(['task_end', 'transcript']).exactOptional(),
  }),
);
