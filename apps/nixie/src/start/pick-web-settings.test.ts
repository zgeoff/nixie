import { expect, test } from 'bun:test';
import { pickWebSettings } from './pick-web-settings.ts';

test('it picks each limit, the address of a search and its price in dollars', () => {
  const picked = pickWebSettings({
    NIXIE_WEB_FETCH_BODY_BYTES: 1024,
    NIXIE_WEB_FETCH_IMAGE_BYTES: 2048,
    NIXIE_WEB_FETCH_IMAGE_LONG_EDGE: 800,
    NIXIE_WEB_FETCH_TIMEOUT_MS: 5000,
    NIXIE_WEB_FETCH_REDIRECTS: 0,
    NIXIE_WEB_FETCH_TEXT_BYTES: 512,
    NIXIE_WEB_FETCH_LINK_PATH_CHARS: 12,
    NIXIE_WEB_FETCH_PAGE_STORE_BYTES: 4096,
    NIXIE_WEB_FETCH_CACHE_MS: 1,
    NIXIE_WEB_FETCH_BACKOFF_MS: 2,
    NIXIE_WEB_FETCH_BACKOFF_CAP_MS: 3,
    NIXIE_WEB_FETCH_BACKOFF_WAIT_MS: 4,
    NIXIE_WEB_FETCH_SECRET_TYPED_URL_COVERS: 'named_url',
    NIXIE_SEARCH_PRICE_MICROS: 15_000,
    NIXIE_SEARCH_API_URL: 'https://search.example/v2',
  });

  expect(picked).toStrictEqual({
    limits: {
      pageBytes: 1024,
      pictureBytes: 2048,
      pictureLongEdge: 800,
      timeLimitMs: 5000,
      redirects: 0,
      partBytes: 512,
      linkPathChars: 12,
      transcriptBytes: 4096,
      copyMs: 1,
      pauseMs: 2,
      mostPauseMs: 3,
      pauseWaitMs: 4,
      typedAddressCovers: 'address',
    },
    search: { dollars: 0.015, address: 'https://search.example/v2/search' },
  });
});

test.each([
  ['a trailing slash', 'https://search.example/v2/', 'https://search.example/v2/search'],
  ['several trailing slashes', 'https://search.example/v2//', 'https://search.example/v2/search'],
  ['a trailing backslash', 'https://search.example/v2\\', 'https://search.example/v2/search'],
  [
    'two slashes and a final dot',
    'https://search.example/v2//.',
    'https://search.example/v2/search',
  ],
  ['a trailing space', 'https://search.example/v2 ', 'https://search.example/v2%20/search'],
  [
    'a slash followed by a trailing space',
    'https://search.example/v2/ ',
    'https://search.example/v2/%20/search',
  ],
  [
    'an encoded slash followed by a trailing slash',
    'https://search.example/v2%2F/',
    'https://search.example/v2%2F/search',
  ],
  ['no path', 'https://search.example', 'https://search.example/search'],
  ['a space after the host', 'https://search.example ', 'https://search.example/search'],
  ['a query', 'https://search.example/v2?area=eu/', 'https://search.example/v2/search?area=eu/'],
  ['a hash', 'https://search.example/v2#notes/', 'https://search.example/v2/search#notes/'],
  [
    'a port, a slash, a query and a hash',
    'https://search.example:8443/v2/?area=eu&area=uk#notes',
    'https://search.example:8443/v2/search?area=eu&area=uk#notes',
  ],
])('it adds the search to the path alone of an address with %s', (_, apiURL, address) => {
  expect(pickWebSettings({ NIXIE_SEARCH_API_URL: apiURL })).toStrictEqual({
    limits: {},
    search: { address },
  });
});

test('it picks nothing for a deployment that sets none', () => {
  expect(pickWebSettings({})).toStrictEqual({ limits: {}, search: {} });
});
