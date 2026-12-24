import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { MCP_KINDS } from '../constants.ts';
import { listedToolSchema } from '../schema/listed-tool-schema.ts';
import type { ListedTool } from '../types.ts';

const listed = z.object({ tools: z.array(listedToolSchema) });

export function parseListed(payload: unknown): readonly ListedTool[] {
  return parseStored(MCP_KINDS.listed, listed, payload).tools;
}
