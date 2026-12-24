import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { TOOL_USE_KEPT_KIND } from '../constants.ts';

const storedToolUse = z.object({
  momentID: z.string(),
  seq: z.int(),
  position: z.int(),
  atMs: z.int(),
  actionID: z.string().nullable(),
  name: z.string(),
  outcome: z.string().nullable(),
});

export type ToolUseClear = z.infer<typeof storedToolUse>;

export function parseToolUseClear(clear: unknown): ToolUseClear {
  return parseStored(TOOL_USE_KEPT_KIND, storedToolUse, clear);
}
