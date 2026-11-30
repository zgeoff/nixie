import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';
import { resumeStateSchema } from '../resume/resume-state-schema';

export const taskPausedCodec = defineRecordCodec(
  'task.paused',
  z.object({ taskID: z.string(), resumeState: resumeStateSchema }),
);
