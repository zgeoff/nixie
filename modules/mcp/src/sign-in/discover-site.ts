import { SendRefusedError } from '@heynixie/kernel';
import { z } from 'zod';
import type { ServerAddress, SignInSite } from '../types.ts';

interface SiteRequest {
  readonly method: 'GET' | 'POST';
  readonly headers: Readonly<Record<string, string>>;
  readonly body?: string;
}

// One request, to an origin that the rules allowed.
export type SiteFetch = (url: URL, init: SiteRequest) => Promise<Response>;

const NAMED_DESCRIPTION = /\bresource_metadata\s*=\s*(?:"(?<quoted>[^"]*)"|(?<plain>[^\s",]+))/iu;

const serverSchema = z.object({
  resource: z.string(),
  authorization_servers: z.array(z.string()).min(1),
});

// Where you sign in to a server. It follows the server's answer to a request with no token to the
// server's description of itself, and from there to the description that the sign-in site gives of
// itself. It throws a refusal that says why there is none, in nixie's own words.
export async function discoverSite(
  address: ServerAddress,
  fetchFrom: SiteFetch,
): Promise<SignInSite> {
  const plainOrigin = address.within === null ? undefined : address.origin;
  const server = parseAddress(address.url, plainOrigin);

  const challenge = await fetchFrom(server, {
    method: 'POST',
    headers: {
      accept: 'application/json, text/event-stream',
      'content-type': 'application/json',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
  });

  await challenge.body?.cancel();

  const named = NAMED_DESCRIPTION.exec(challenge.headers.get('www-authenticate') ?? '')?.groups;
  const usual = buildWellKnown(server, 'oauth-protected-resource');
  const descriptionURL = parseAddress(named?.['quoted'] ?? named?.['plain'] ?? usual, plainOrigin);

  const body = await readJSON(fetchFrom, descriptionURL);

  const described = serverSchema.safeParse(body).data;
  const issuer = described?.authorization_servers[0];

  if (described === undefined || issuer === undefined) {
    throw buildRefusal('the server does not say where to sign in');
  }

  if (toPlainAddress(described.resource) !== toPlainAddress(server.href)) {
    throw buildRefusal('the server describes another address than its own');
  }

  return discoverEndpoints(parseAddress(issuer), fetchFrom);
}

// nixie keeps the addresses, so a site can't fill the log with long ones.
const MAX_ADDRESS_CHARS = 2048;

// Every request and every later step uses the address that this returns.
function parseAddress(text: string, plainOrigin?: string): URL {
  const url = URL.parse(text);

  const isAllowed =
    url?.protocol === 'https:' || (url?.protocol === 'http:' && url.origin === plainOrigin);

  if (!isAllowed || url === null || url.username !== '' || url.password !== '') {
    throw buildRefusal('an address that a sign-in needs is not https');
  }

  if (url.href.length > MAX_ADDRESS_CHARS) {
    throw buildRefusal('an address that a sign-in needs is too long');
  }

  return url;
}

// Looking for the site only reads, so nothing changed whatever stopped it.
function buildRefusal(reason: string): SendRefusedError {
  return new SendRefusedError(reason, { changed: 'nothing' });
}

function buildWellKnown(url: URL, name: string): string {
  const path = url.pathname === '/' ? '' : url.pathname;

  return `${url.origin}/.well-known/${name}${path}`;
}

async function readJSON(fetchFrom: SiteFetch, url: URL): Promise<unknown> {
  const response = await fetchFrom(url, {
    method: 'GET',
    headers: { accept: 'application/json' },
  });

  if (!response.ok) {
    await response.body?.cancel();

    return null;
  }

  const text = await response.text();

  try {
    const body: unknown = JSON.parse(text);

    return body;
  } catch {
    return null;
  }
}

function toPlainAddress(text: string): string | null {
  return URL.parse(text)?.href.replace(/\/+$/u, '') ?? null;
}

const siteSchema = z.object({
  // The one that nixie keeps as the site writes it.
  issuer: z.string().max(MAX_ADDRESS_CHARS),
  authorization_endpoint: z.string(),
  token_endpoint: z.string(),
  revocation_endpoint: z.string().optional(),
  code_challenge_methods_supported: z.array(z.string()).optional(),
});

async function discoverEndpoints(issuer: URL, fetchFrom: SiteFetch): Promise<SignInSite> {
  const descriptionURL = parseAddress(buildWellKnown(issuer, 'oauth-authorization-server'));

  const body = await readJSON(fetchFrom, descriptionURL);

  const site = siteSchema.safeParse(body).data;

  if (site === undefined) {
    throw buildRefusal('the sign-in site does not describe itself');
  }

  // A site that spoke for another issuer would be handed the codes of that one.
  if (toPlainAddress(site.issuer) !== toPlainAddress(issuer.href)) {
    throw buildRefusal('the sign-in site gives another name than the server does');
  }

  if (site.code_challenge_methods_supported?.includes('S256') !== true) {
    throw buildRefusal('the sign-in site does not offer PKCE with S256, which keeps a code safe');
  }

  const revokeURL = site.revocation_endpoint;

  return {
    // As the site writes it, because each return of a sign-in repeats it letter for letter.
    issuer: site.issuer,
    authorizeURL: parseAddress(site.authorization_endpoint).href,
    tokenURL: parseAddress(site.token_endpoint).href,
    revokeURL: revokeURL === undefined ? null : parseAddress(revokeURL).href,
  };
}
