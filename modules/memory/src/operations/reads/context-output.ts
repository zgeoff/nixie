import { z } from 'zod';
import {
  recalledItemOutput,
  searchFallbackOutput,
  searchModeOutput,
} from '../recalled-item-output.ts';

// What memory.context returns.
export const contextOutput = z.object({
  pinned: z.array(recalledItemOutput),
  triggered: z.array(recalledItemOutput),
  searchMode: searchModeOutput,
  fallback: searchFallbackOutput.optional(),
});
