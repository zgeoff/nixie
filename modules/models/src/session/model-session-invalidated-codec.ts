import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';
import { sessionCleanupCauseShape } from './session-cleanup-cause-shape';

export const modelSessionInvalidatedCodec = defineRecordCodec(
  'model.session_invalidated',
  z.object({
    ...sessionCleanupCauseShape,

    // What wrote the invalidation: task_end for the removal of an ended task's keys, and transcript
    // for a forget's finish, which invalidates every live transcript. A session cleanup writes none.
    scope: z.enum(['task_end', 'transcript']).exactOptional(),
  }),
);
