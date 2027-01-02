export interface ActivitySearch {
  // the action where the timeline starts, or none for the latest activity
  readonly action?: string;
}

// The activity page's search from the address bar.
export function readActivitySearch(search: Record<string, unknown>): ActivitySearch {
  const action = search['action'];

  return typeof action === 'string' && action !== '' ? { action } : {};
}
