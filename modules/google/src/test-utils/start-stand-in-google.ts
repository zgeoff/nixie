import { checkNetworkPass } from '@heynixie/kernel';
import type { PassNetwork } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { GOOGLE, PERMISSION_SCOPES } from '../constants.ts';
import type { Permission } from '../types.ts';
import { answerProbe } from './answer-probe.ts';
import { buildFailure } from './build-failure.ts';
import { buildIDToken } from './build-id-token.ts';
import { createStandInCalendar } from './calendar/create-stand-in-calendar.ts';
import type { StandInCalendar } from './calendar/types.ts';
import type { StandInAPI, StandInRequest } from './types.ts';

export interface StandInAccount {
  readonly subject: string;
  readonly address: string;
}

interface Consent {
  readonly account: StandInAccount;

  // What you leave unticked on Google's page.
  readonly leftOut: readonly Permission[];

  // How long the sign-in lasts, or null for one with no end.
  readonly lastsMs: number | null;
}

interface Grant extends Consent {
  readonly scopes: readonly string[];
}

export interface StandInGoogle {
  // The way out to the stand-in, which holds each request to its pass and follows no redirect.
  readonly network: PassNetwork & { readonly localOrigins: ReadonlySet<string> };

  // Every request to an API and to the token site, in order.
  readonly requests: readonly StandInRequest[];

  // Finishes Google's page for the account, and returns the query that your browser comes back with.
  readonly agree: (
    authorizeURL: string,
    account: StandInAccount,
    options?: Partial<Omit<Consent, 'account'>>,
  ) => Promise<URLSearchParams>;

  // Ends every sign-in of the account, as when you remove nixie's access on Google's own page.
  readonly endGrants: (address: string) => void;

  // The APIs that are off in your Google project.
  readonly offAPIs: Set<Permission>;

  // What the next requests to an address answer in place of the usual, by the real address, until it is
  // taken out.
  readonly answers: Map<string, () => Response | Promise<Response>>;

  // Runs before each request to an API is answered.
  readonly hooks: {
    onRequest: (request: StandInRequest) => Promise<void>;

    // Whether Google goes silent on the request: before it does anything, or after it did what was asked.
    // nixie then hears nothing until it gives up.
    isSilent: (request: StandInRequest, when: 'before' | 'after') => boolean;
  };
  readonly calendar: StandInCalendar;

  // Returns once no request is out but those Google is silent on, and says whether any was.
  readonly waitForAnswers: () => Promise<boolean>;
  readonly stop: () => Promise<void>;
}

// Says which request of the test's network it is, so the server can tell the network which one gets
// no answer.
const NUMBER_HEADER = 'x-stand-in-number';

// A Google on loopback, with its own page, its token site and the APIs that nixie uses. Each real
// address is a path of it, such as /oauth2.googleapis.com/token.
export function startStandInGoogle(): StandInGoogle {
  const requests: StandInRequest[] = [];

  const offAPIs = new Set<Permission>();
  const answers = new Map<string, () => Response | Promise<Response>>();
  const codes = new Map<string, Consent & { readonly scopes: readonly string[] }>();
  const refreshTokens = new Map<string, Grant>();
  const accessTokens = new Map<string, Grant>();

  const hooks: StandInGoogle['hooks'] = {
    onRequest: () => Promise.resolve(),
    isSilent: () => false,
  };

  const calendar = createStandInCalendar();

  // The probe answers what no other API does.
  const apis: readonly StandInAPI[] = [calendar.api, answerProbe];

  const next: { consent: Consent | null; count: number; sent: number } = {
    consent: null,
    count: 0,
    sent: 0,
  };

  // The requests that are out, by number, and those among them that get no answer.
  const out = new Map<string, Promise<unknown>>();
  const silent = new Set<string>();

  const silence = { next: Promise.withResolvers<void>() };

  const goSilent = (number: string): Promise<Response> => {
    const told = silence.next;

    silent.add(number);

    silence.next = Promise.withResolvers();

    told.resolve();

    return new Promise(() => {});
  };

  const listAwaited = (): Promise<unknown>[] =>
    [...out].filter(([number]) => !silent.has(number)).map(([, sending]) => sending);

  const makeToken = (kind: string): string => {
    next.count += 1;

    return `${kind}-turnip-${String(next.count)}`;
  };

  const endGrants = (address: string): void => {
    for (const tokens of [refreshTokens, accessTokens]) {
      for (const [token, grant] of tokens) {
        if (grant.account.address === address) {
          tokens.delete(token);
        }
      }
    }
  };

  const answerPage = (query: URLSearchParams): Response => {
    const consent = next.consent;

    invariant(consent !== null, 'the test says who agrees');

    const leftOut = new Set<string>(consent.leftOut.map((one) => PERMISSION_SCOPES[one]));

    const code = makeToken('code');

    codes.set(code, {
      ...consent,
      scopes: (query.get('scope') ?? '').split(' ').filter((scope) => !leftOut.has(scope)),
    });

    const back = new URL(query.get('redirect_uri') ?? '');

    back.searchParams.set('state', query.get('state') ?? '');
    back.searchParams.set('code', code);
    back.searchParams.set('iss', GOOGLE.issuer);

    return new Response(null, { status: 302, headers: { location: back.href } });
  };

  const answerToken = (form: URLSearchParams): Response => {
    const code = form.get('code');

    if (code === null) {
      const grant = refreshTokens.get(form.get('refresh_token') ?? '');

      if (grant === undefined) {
        return Response.json({ error: 'invalid_grant' }, { status: 400 });
      }

      const accessToken = makeToken('access');

      accessTokens.set(accessToken, grant);

      return Response.json({ access_token: accessToken, expires_in: 3600 });
    }

    const grant = codes.get(code);

    codes.delete(code);

    if (grant === undefined) {
      return Response.json({ error: 'invalid_grant' }, { status: 400 });
    }

    const accessToken = makeToken('access');
    const refreshToken = makeToken('refresh');

    accessTokens.set(accessToken, grant);
    refreshTokens.set(refreshToken, grant);

    return Response.json({
      access_token: accessToken,
      refresh_token: refreshToken,
      expires_in: 3600,
      scope: grant.scopes.join(' '),
      id_token: buildIDToken({
        iss: GOOGLE.issuer,
        aud: form.get('client_id'),
        exp: 9_000_000_000,
        sub: grant.account.subject,
        email: grant.account.address,
      }),
      ...(grant.lastsMs === null ? {} : { refresh_token_expires_in: grant.lastsMs / 1000 }),
    });
  };

  // Google ends every token that nixie's client holds of the account, whichever one it is given.
  const answerRevoke = (form: URLSearchParams): Response => {
    const token = form.get('token') ?? '';
    const grant = refreshTokens.get(token) ?? accessTokens.get(token);

    if (grant === undefined) {
      return Response.json({ error: 'invalid_token' }, { status: 400 });
    }

    endGrants(grant.account.address);

    return Response.json({});
  };

  const answerAPI = async (request: StandInRequest, grant: Grant | null): Promise<Response> => {
    const [found] = apis.flatMap((api) => api(request) ?? []);

    if (found === undefined) {
      return buildFailure(404, 'notFound');
    }

    if (grant === null) {
      return buildFailure(401, 'authError');
    }

    if (offAPIs.has(found.permission)) {
      return buildFailure(403, 'accessNotConfigured');
    }

    if (!grant.scopes.includes(PERMISSION_SCOPES[found.permission])) {
      return buildFailure(403, 'insufficientPermissions');
    }

    const answer = await found.answer();

    return answer;
  };

  const answerRequest = async (sent: Request): Promise<Response> => {
    const url = new URL(sent.url);

    const address = `https:/${url.pathname}`;

    if (address === GOOGLE.authorizeURL) {
      return answerPage(url.searchParams);
    }

    const token = (sent.headers.get('authorization') ?? '').replace(/^Bearer /u, '');
    const grant = accessTokens.get(token) ?? null;

    const body = await sent.text();

    const headers = new Headers(sent.headers);

    const number = headers.get(NUMBER_HEADER) ?? '';

    headers.delete(NUMBER_HEADER);

    const request: StandInRequest = {
      method: sent.method,
      address,
      query: url.searchParams,
      headers,
      body,
      account: grant?.account.address ?? null,
    };

    requests.push(request);

    const asked = answers.get(address);

    if (asked !== undefined) {
      return asked();
    }

    if (address === GOOGLE.tokenURL) {
      return answerToken(new URLSearchParams(body));
    }

    if (address === GOOGLE.revokeURL) {
      return answerRevoke(new URLSearchParams(body));
    }

    await hooks.onRequest(request);

    if (hooks.isSilent(request, 'before')) {
      return goSilent(number);
    }

    const answer = await answerAPI(request, accessTokens.get(token) ?? null);

    return hooks.isSilent(request, 'after') ? goSilent(number) : answer;
  };

  const site = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: answerRequest });
  const origin = `http://127.0.0.1:${String(site.port)}`;
  const toLocal = (address: string): string => address.replace(/^https:\//u, origin);

  // The whole reply is read here, so a test can wait until nothing is out.
  const send = async (url: string, init: RequestInit): Promise<Response> => {
    const reply = await fetch(toLocal(url), { ...init, redirect: 'manual' });
    const bytes = await reply.arrayBuffer();

    if (reply.status >= 300 && reply.status < 400) {
      throw new Error('the stand-in answered with a redirect, which nixie does not follow');
    }

    return new Response(bytes, reply);
  };

  return {
    network: {
      localOrigins: new Set(),
      fetch: async (pass, url, init = {}) => {
        const checked = checkNetworkPass(pass, url);
        const { secret, maxBytes, ...plain } = init;

        invariant(secret === undefined, 'a secret is put in place before the way out');

        const signals = [checked.signal, ...(plain.signal ? [plain.signal] : [])];

        const headers = new Headers(plain.headers);

        next.sent += 1;

        const number = String(next.sent);

        headers.set(NUMBER_HEADER, number);

        const sending = send(url, { ...plain, headers, signal: AbortSignal.any(signals) });

        out.set(number, sending);

        try {
          const reply = await sending;

          checked.noteHeard();

          return reply;
        } finally {
          out.delete(number);
          silent.delete(number);
        }
      },
      connect: () => Promise.reject(new Error('the stand-in opens no socket')),
    },
    requests,
    agree: async (authorizeURL, account, options = {}) => {
      next.consent = { account, leftOut: [], lastsMs: null, ...options };

      const reply = await fetch(toLocal(authorizeURL), { redirect: 'manual' });

      return new URL(reply.headers.get('location') ?? '').searchParams;
    },
    endGrants,
    offAPIs,
    answers,
    hooks,
    calendar,
    waitForAnswers: async () => {
      const wasOut = listAwaited().length > 0;

      while (listAwaited().length > 0) {
        await Promise.race([Promise.allSettled(listAwaited()), silence.next.promise]);
      }

      return wasOut;
    },
    stop: () => site.stop(true),
  };
}
