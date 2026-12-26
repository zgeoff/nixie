import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { MCP_KINDS } from '../constants.ts';
import { leftOutToolSchema } from '../schema/left-out-tool-schema.ts';
import { listedToolSchema } from '../schema/listed-tool-schema.ts';
import { protocolFormSchema } from '../schema/protocol-form-schema.ts';

const unchangedToolSchema = z.object({ name: z.string(), seq: z.number() });

const listedSchema = z.object({
  tools: z.array(listedToolSchema),
  leftOut: z.array(leftOutToolSchema),
  protocol: protocolFormSchema,

  // What the listings before it left, because their words are dropped.
  serverID: z.string(),
  gone: z.array(z.string()),

  // Each tool that is the same as in the listing before, with the place in the log of the first one that
  // held it so. Any other tool is new or changed in this one.
  unchanged: z.array(unchangedToolSchema),
});

export function parseListed(payload: unknown): z.output<typeof listedSchema> {
  return parseStored(MCP_KINDS.listed, listedSchema, payload);
}
