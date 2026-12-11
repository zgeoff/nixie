import type { PageFetch } from './page-fetch';

// The refusal sentence for a URL that a deny rule covers, or null. A hop that reaches a blocked
// site ends the fetch the same way as the first URL.
export async function refuseBlockedPlace(
  fetching: Pick<PageFetch, 'findBlockedPlace'>,
  url: string,
): Promise<string | null> {
  const ruleID = await fetching.findBlockedPlace?.(url);

  return ruleID === undefined || ruleID === null
    ? null
    : `the rule ${ruleID} denies the site, so it was not fetched`;
}
