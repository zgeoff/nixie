import type { QueryVector, SearchResult } from '../types.ts';

export interface SearchState {
  // False with no encoder wired, or when the owner declares no vectors.
  readonly isVectoring: boolean;
  readonly query: QueryVector;
  readonly hasWaiting: boolean;
}

// Says which rankings a result holds. Matching by meaning needs the query's own vector, so stored
// vectors alone never make a search hybrid.
export function pickSearchMode(state: SearchState): Pick<SearchResult, 'mode' | 'fallback'> {
  if (!state.isVectoring) {
    return { mode: 'keyword' };
  }

  if (state.query.kind === 'none' && state.query.reason === 'failed') {
    return { mode: 'keyword', fallback: 'encoder-failed' };
  }

  if (state.query.kind === 'none' && state.query.reason !== 'no-text') {
    return { mode: 'keyword', fallback: 'rebuilding' };
  }

  return state.hasWaiting ? { mode: 'hybrid', fallback: 'rebuilding' } : { mode: 'hybrid' };
}
