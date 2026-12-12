import type { Settled } from '../settle/types';
import { toolSearchName } from './constants';
import { toolSearchResultSchema } from './tool-search-result-schema';

// The tools a call's result loads: the names a search found, which may be none, or null for a
// result that loads nothing because it is no search's, or the search failed or was refused.
export function pickResultLoads(tool: string, settled: Settled): string[] | null {
  if (tool !== toolSearchName || settled.outcome !== 'result' || settled.reply.kind !== 'typed') {
    return null;
  }

  const parsed = toolSearchResultSchema.safeParse(settled.reply.result);

  return parsed.success ? parsed.data.tools : null;
}
