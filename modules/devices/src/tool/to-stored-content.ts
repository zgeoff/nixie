import type { RegionContent } from '@heynixie/contract';
import type { JSONObject } from '@heynixie/log/records';

// The content as a JSON object, which leaves out a label or the images that the call left out.
export function toStoredContent(content: RegionContent): JSONObject {
  if (content.kind === 'live' && content.live === 'countdown') {
    const countdown = { kind: content.kind, live: content.live, to: content.to };

    return content.label === undefined ? countdown : { ...countdown, label: content.label };
  }

  if (content.kind === 'html') {
    return {
      kind: content.kind,
      html: content.html,
      ...(content.images === undefined ? {} : { images: content.images }),
      ...(content.packages === undefined ? {} : { packages: content.packages }),
      ...(content.fetches === undefined ? {} : { fetches: toStoredFetches(content.fetches) }),
    };
  }

  return content;
}

// A fetch as the stored JSON holds it, which leaves out a refresh that the call left out.
function toStoredFetches(
  fetches: NonNullable<Extract<RegionContent, { kind: 'html' }>['fetches']>,
): JSONObject[] {
  return fetches.map((fetch): JSONObject =>
    fetch.refreshMinutes === undefined
      ? { url: fetch.url }
      : { url: fetch.url, refreshMinutes: fetch.refreshMinutes },
  );
}
