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

    // The tool name that the action hash covers, on a record that a rename moved to a new name
    // after the hash was made, so that an approved call rebuilds the same hash.
    hashedTool: z.string().exactOptional(),
    model: z.string().exactOptional(),
    profile: z.string().exactOptional(),
    taskRunID: z.string().exactOptional(),
    deadlineAt: z.number().nullable().exactOptional(),
    pinHash: z.string().exactOptional(),
    definitionsHash: z.string().exactOptional(),

    // The model message's sequence and the call's place in it, as `<sequence>:<place>`, which find
    // the call after a crash. Only a call that a step records under such a key holds one. The
    // payload is never erased, so the schema takes digits alone and no text the model wrote.
    callKey: z
      .string()
      .regex(/^\d+:\d+$/u)
      .exactOptional(),
  }),
);
