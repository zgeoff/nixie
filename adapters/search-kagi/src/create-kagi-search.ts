import { findErrorDetail } from './find-error-detail.ts';
import { kagiReplySchema } from './kagi-reply-schema.ts';
import { pickRetryAfterMs } from './pick-retry-after-ms.ts';
import { toPlainText } from './to-plain-text.ts';
import type { KagiInput, KagiOptions, KagiReach, KagiReply, KagiSearch } from './types.ts';

const KAGI_ADDRESS = 'https://kagi.com/api/v1/search';

// Kagi charges $12 for 1000 searches (https://kagi.com/api/pricing).
const KAGI_DOLLARS = 0.012;

export function createKagiSearch(options: KagiOptions = {}): KagiSearch {
  const address = options.address ?? KAGI_ADDRESS;

  return {
    name: 'Kagi',
    address,
    dollars: options.dollars ?? KAGI_DOLLARS,
    readHits: (input, reach) => readReply(address, input, reach),
  };
}

const REPLY_MOST_BYTES = 2 * 1024 * 1024;

async function readReply(address: string, input: KagiInput, reach: KagiReach): Promise<KagiReply> {
  const response = await reach.network.fetch(address, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(buildRequest(input)),
    secret: reach.key,
    signal: reach.signal,
    maxBytes: REPLY_MOST_BYTES,
  });

  const text = await response.text();

  return parseReply(response, tryParseJSON(text));
}

function buildRequest(input: KagiInput) {
  const lens = {
    ...(input.sites.length === 0 ? {} : { sites_included: input.sites }),
    ...(input.freshness === null ? {} : { time_relative: input.freshness }),
  };

  return {
    query: input.query,
    workflow: 'search',
    limit: input.limit,
    ...(Object.keys(lens).length === 0 ? {} : { lens }),
  };
}

// A 429 is a rate limit, a 5xx can clear, and any other status is a refusal that another try would
// not change.
function parseReply(response: Response, body: unknown): KagiReply {
  if (response.status !== 200) {
    const detail = findErrorDetail(body);

    return response.status === 429
      ? { kind: 'rate-limited', retryAfterMs: pickRetryAfterMs(response.headers), detail }
      : { kind: response.status >= 500 ? 'failed' : 'refused', detail };
  }

  const reply = kagiReplySchema.safeParse(body);

  if (!reply.success) {
    return { kind: 'unreadable', detail: 'Kagi answered with results that nixie cannot read' };
  }

  return {
    kind: 'hits',
    hits: reply.data.data.search.map((found) => ({
      title: toPlainText(found.title),
      url: found.url,
      snippet: typeof found.snippet === 'string' ? toPlainText(found.snippet) : null,

      // Kagi can set the time of day to the moment of the search, so nixie keeps the day alone.
      date: found.time?.slice(0, 'YYYY-MM-DD'.length) ?? null,
    })),
  };
}

function tryParseJSON(text: string): unknown {
  try {
    const parsed: unknown = JSON.parse(text);

    return parsed;
  } catch {
    return null;
  }
}
