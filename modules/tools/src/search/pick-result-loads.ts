import { z } from 'zod';
import type { Settled } from '../settle/types';
import { toolSearchName } from './constants';

const searchResultSchema = z.object({ tools: z.array(z.string()) });

// The tools a call's result loads: the names a search found, which may be none, or null for a
// result that loads nothing because it is no search's, or the search failed or was refused.
export function pickResultLoads(tool: string, settled: Settled): string[] | null {
  if (tool !== toolSearchName || settled.outcome !== 'result' || settled.reply.kind !== 'typed') {
    return null;
  }

  const parsed = searchResultSchema.safeParse(settled.reply.result);

  return parsed.success ? parsed.data.tools : null;
}
