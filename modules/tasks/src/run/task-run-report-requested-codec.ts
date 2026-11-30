import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

export const taskRunReportRequestedCodec = defineRecordCodec(
  'task.run_report_requested',
  z.object({
    taskID: z.string(),
    runID: z.string(),
    stepKey: z.string(),
    reportID: z.string(),

    // true: the summary is outside content
    outside: z.boolean().exactOptional(),
  }),
);
