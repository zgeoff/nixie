import { z } from 'zod';

const bodySchema = z.record(z.string(), z.unknown());

// The JSON object that a request recorded by the scripted model API sent as its body
export function parseRequestBody(text: string | undefined): Record<string, unknown> {
  return bodySchema.parse(JSON.parse(text ?? ''));
}
