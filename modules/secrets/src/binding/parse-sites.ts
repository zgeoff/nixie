import type { Sites } from '../types.ts';
import { sitesSchema } from './sites-schema.ts';

// Throws for sites that name none, that name one which is no web address, or that could reach more
// than their owner meant.
export function parseSites(value: unknown): Sites {
  return sitesSchema.parse(value);
}
