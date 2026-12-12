import type { ResolvedProfile } from '@heynixie/models';

// A loop profile turns tool search on unless it sets `tool_search: false`. The opening's deferred
// tools and the prompt's tool group lines both follow it.
export function isLoopToolSearch(profile: ResolvedProfile): boolean {
  return profile.profile.harness === 'loop' && profile.profile.toolSearch;
}
