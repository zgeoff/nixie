import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { MCP_KINDS } from '../constants.ts';
import { leftOutToolSchema } from '../schema/left-out-tool-schema.ts';
import { listedToolSchema } from '../schema/listed-tool-schema.ts';
import { protocolFormSchema } from '../schema/protocol-form-schema.ts';
import type { Listing } from '../types.ts';

const listedSchema = z.object({
  tools: z.array(listedToolSchema),
  leftOut: z.array(leftOutToolSchema),
  protocol: protocolFormSchema,
});

export function parseListed(payload: unknown): Listing {
  return parseStored(MCP_KINDS.listed, listedSchema, payload);
}
