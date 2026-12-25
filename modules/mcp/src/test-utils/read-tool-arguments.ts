import type { JsonObject } from '@heynixie/kernel';
import { z } from 'zod';

const argumentsSchema = z.record(z.string(), z.json());

const callSchema = z.object({
  method: z.literal('tools/call'),
  params: z.object({ arguments: argumentsSchema }),
});

// The arguments of a request that calls a tool, or null for any other request. Whoever answers the request
// can still read its body.
export async function readToolArguments(request: Request): Promise<JsonObject | null> {
  const body = await request.clone().text();

  if (body === '') {
    return null;
  }

  return callSchema.safeParse(JSON.parse(body)).data?.params.arguments ?? null;
}
