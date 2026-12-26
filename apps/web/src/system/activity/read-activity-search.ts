export interface ActivitySearch {
  // the one action to show, or none for the whole list
  readonly action?: string;
}

// The activity page's search from the address bar.
export function readActivitySearch(search: Record<string, unknown>): ActivitySearch {
  const action = search['action'];

  return typeof action === 'string' && action !== '' ? { action } : {};
}
