import { z } from 'zod';
import type { TestModelOptions } from '../types.ts';

const testModelSchema = z.strictObject({
  baseURL: z.url({ protocol: /^https?$/u }).refine(isLoopbackURL, 'use a loopback URL'),
  model: z.string().min(1),
  effort: z.enum(['low', 'medium']),
  contextWindow: z.int().positive(),
  plan: z.boolean().exactOptional(),
});

export function parseTestModel(text: string): TestModelOptions {
  return testModelSchema.parse(JSON.parse(text));
}

function isLoopbackURL(text: string): boolean {
  const url = URL.parse(text);

  return (
    url !== null &&
    ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname) &&
    url.username === '' &&
    url.password === ''
  );
}
