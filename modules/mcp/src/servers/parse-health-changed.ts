import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { MCP_KINDS } from '../constants.ts';

const healthSchema = z.object({ isUnhealthy: z.boolean(), reason: z.string().nullable() });

export function parseHealthChanged(payload: unknown): z.output<typeof healthSchema> {
  return parseStored(MCP_KINDS.healthChanged, healthSchema, payload);
}
