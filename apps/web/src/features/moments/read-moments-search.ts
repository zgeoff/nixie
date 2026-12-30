import type { MomentsSearch } from './types.ts';

// The search of the moments page from the address bar.
export function readMomentsSearch(search: Record<string, unknown>): MomentsSearch {
  const query = search['query'];
  const whose = search['whose'];

  return {
    ...(typeof query === 'string' && query !== '' ? { query } : {}),
    ...(search['retired'] === true ? { retired: true } : {}),
    ...(typeof whose === 'string' && whose !== '' ? { whose } : {}),
  };
}
