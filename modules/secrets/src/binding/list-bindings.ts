import type { Binding, Sites } from '../types.ts';

// Each binding that the sites hold. A value that goes where the approved action says has none.
export function listBindings(sites: Sites): readonly Binding[] {
  if ('approvedByAction' in sites) {
    return [];
  }

  return 'origins' in sites ? [sites] : sites;
}
