import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { MCP_KINDS } from '../constants.ts';
import { callAskSchema } from '../schema/call-ask-schema.ts';

const callAskedSchema = z.object({ actionID: z.string(), ask: callAskSchema });

export function parseCallAsked(payload: unknown): z.output<typeof callAskedSchema> {
  return parseStored(MCP_KINDS.callAsked, callAskedSchema, payload);
}
