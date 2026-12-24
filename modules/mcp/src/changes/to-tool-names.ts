import type { z } from 'zod';
import type { toolNamesSchema } from './tool-names-schema.ts';

const MAX_NAMED = 10;

export function toToolNames(names: readonly string[]): z.output<typeof toolNamesSchema> {
  return { named: names.slice(0, MAX_NAMED), more: Math.max(names.length - MAX_NAMED, 0) };
}
