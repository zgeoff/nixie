import { startStandInGoogle } from '@heynixie/google/test-utils/stand-in-google';
import type { StandInAccount, StandInGoogle } from '@heynixie/google/test-utils/stand-in-google';
import { standInAccounts } from './constants.ts';

export interface GoogleAPI {
  // What the accounts hold, and where nixie's own requests go.
  readonly google: StandInGoogle;

  // The address on this machine of each origin that nixie's server asks.
  readonly standIns: Readonly<Record<string, string>>;

  // The origin that the browser goes to in place of accounts.google.com.
  readonly pageURL: string;
  readonly stop: () => Promise<void>;
}

const ACCOUNTS_ORIGIN = 'https://accounts.google.com';

const SERVER_HOSTS = [
  'oauth2.googleapis.com',
  'gmail.googleapis.com',
  'www.googleapis.com',
  'docs.googleapis.com',
  'sheets.googleapis.com',
];

// A Google on this machine, with a page of its own that asks which invented account to sign in to. The
// page sends the browser back to nixie as Google does, with a code or with the refusal.
export function startGoogleAPI(readNowMs: () => number): GoogleAPI {
  const google = startStandInGoogle();

  google.gmail.settings.nowMs = readNowMs;

  google.drive.seed('fern@example.org', {
    name: 'Harbor roster',
    mimeType: 'application/vnd.google-apps.document',
    isShared: true,
    text: 'The launch is at nine.\nBring a lantern.',
  });

  google.drive.seed('fern@example.org', {
    name: 'Garden ledger',
    mimeType: 'application/vnd.google-apps.spreadsheet',
    sheets: {
      Orders: [
        ['Date', 'Item', 'Cost'],
        ['12 April', 'Seed trays', 18.5],
      ],
      Archive: [],
    },
  });

  const answerPage = async (request: Request): Promise<Response> => {
    const asked = new URL(request.url);

    const query = asked.searchParams;
    const choice = query.get('choice');

    if (query.get('redirect_uri') === null) {
      return new Response('nixie asks for no sign-in here', { status: 400 });
    }

    if (choice === null) {
      return buildChoicePage(query);
    }

    query.delete('choice');

    const account = standInAccounts.find((one) => one.address === choice);

    const back =
      account === undefined
        ? buildRefusal(query)
        : await google.agree(`${ACCOUNTS_ORIGIN}${asked.pathname}${asked.search}`, account);

    const location = new URL(query.get('redirect_uri') ?? '');

    location.search = back.toString();

    return new Response(null, { status: 302, headers: { location: location.href } });
  };

  const page = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: answerPage });

  return {
    google,
    standIns: Object.fromEntries(
      SERVER_HOSTS.map((host) => [`https://${host}`, new URL(`/${host}`, google.url).href]),
    ),
    pageURL: page.url.origin,
    stop: async () => {
      await Promise.all([page.stop(true), google.stop()]);
    },
  };
}

function buildChoicePage(query: URLSearchParams): Response {
  const fields = [...query].map(
    ([name, value]) =>
      `<input type="hidden" name="${Bun.escapeHTML(name)}" value="${Bun.escapeHTML(value)}">`,
  );

  const page = `<!doctype html><html lang="en"><title>Stand-in for Google</title><main>
<h1>Stand-in for Google</h1><p>Choose the account that nixie may use.</p>
<form>${fields.join('')}${standInAccounts.map((account) => renderAccount(account)).join('')}
<button name="choice" value="cancel">Cancel</button></form></main></html>`;

  return new Response(page, { headers: { 'content-type': 'text/html; charset=utf-8' } });
}

function renderAccount(account: StandInAccount): string {
  return `<button name="choice" value="${account.address}">Allow ${account.address}</button>`;
}

function buildRefusal(query: URLSearchParams): URLSearchParams {
  return new URLSearchParams({
    error: 'access_denied',
    state: query.get('state') ?? '',
    iss: ACCOUNTS_ORIGIN,
  });
}
