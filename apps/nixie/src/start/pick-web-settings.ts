import type { KagiOptions } from '@heynixie/search-kagi';
import type { WebSettings } from '@heynixie/web-pages';
import { toExactOptional } from '@zgeoff/std';
import type { NixieEnvSettings } from '../types.ts';

export interface NixieWebSettings {
  // The limits of a fetch and of a stored page.
  readonly limits: Partial<WebSettings>;

  // Where a search goes and what it costs.
  readonly search: KagiOptions;
}

type WebSetting = Extract<keyof NixieEnvSettings, `NIXIE_${'WEB_FETCH' | 'SEARCH'}_${string}`>;

const MICROS_PER_DOLLAR = 1_000_000;

// What web search and fetch run with. Each setting left out is left out here too, and keeps its usual
// value.
export function pickWebSettings(
  settings: Partial<Pick<NixieEnvSettings, WebSetting>>,
): NixieWebSettings {
  const covers = settings.NIXIE_WEB_FETCH_SECRET_TYPED_URL_COVERS;
  const priceMicros = settings.NIXIE_SEARCH_PRICE_MICROS;
  const apiURL = settings.NIXIE_SEARCH_API_URL;

  return {
    limits: toExactOptional({
      pageBytes: settings.NIXIE_WEB_FETCH_BODY_BYTES,
      pictureBytes: settings.NIXIE_WEB_FETCH_IMAGE_BYTES,
      pictureLongEdge: settings.NIXIE_WEB_FETCH_IMAGE_LONG_EDGE,
      timeLimitMs: settings.NIXIE_WEB_FETCH_TIMEOUT_MS,
      redirects: settings.NIXIE_WEB_FETCH_REDIRECTS,
      partBytes: settings.NIXIE_WEB_FETCH_TEXT_BYTES,
      linkPathChars: settings.NIXIE_WEB_FETCH_LINK_PATH_CHARS,
      transcriptBytes: settings.NIXIE_WEB_FETCH_PAGE_STORE_BYTES,
      copyMs: settings.NIXIE_WEB_FETCH_CACHE_MS,
      pauseMs: settings.NIXIE_WEB_FETCH_BACKOFF_MS,
      mostPauseMs: settings.NIXIE_WEB_FETCH_BACKOFF_CAP_MS,
      pauseWaitMs: settings.NIXIE_WEB_FETCH_BACKOFF_WAIT_MS,
      typedAddressCovers: covers === 'named_url' ? ('address' as const) : covers,
    }),
    search: toExactOptional({
      dollars: priceMicros === undefined ? undefined : priceMicros / MICROS_PER_DOLLAR,
      address: apiURL === undefined ? undefined : toSearchAddress(apiURL),
    }),
  };
}

function toSearchAddress(apiURL: string): string {
  // The URL parser keeps spaces before a query or fragment and strips spaces at the end.
  const addressWithSpaces = /[?#]/u.test(apiURL)
    ? apiURL
    : apiURL.replace(/ +$/u, (spaces) => '%20'.repeat(spaces.length));

  // Encoded spaces after the host fail to parse.
  const address = URL.parse(addressWithSpaces) ?? new URL(apiURL);

  address.pathname = `${address.pathname.replace(/\/+$/u, '')}/search`;

  return address.href;
}
