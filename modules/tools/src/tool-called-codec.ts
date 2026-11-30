import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';
import type { ToolsRecordKind } from './tools-record-kind';

export const toolCalledCodec = defineRecordCodec(
  'tool_called' satisfies ToolsRecordKind,
  z.object({
    callID: z.string(),
    runID: z.string(),
    toolUseID: z.string().nullable(),
    tool: z.string(),
    model: z.string().exactOptional(),
    profile: z.string().exactOptional(),
    taskRunID: z.string().exactOptional(),
    deadlineAt: z.number().nullable().exactOptional(),
    pinHash: z.string().exactOptional(),
    definitionsHash: z.string().exactOptional(),
  }),
);
