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
import { answerDocs } from './drive/answer-docs.ts';
import { answerSheets } from './drive/answer-sheets.ts';
import { createStandInDrive } from './drive/create-stand-in-drive.ts';
import type { StandInDrive } from './drive/types.ts';
import { createStandInGmail } from './gmail/create-stand-in-gmail.ts';
import type { StandInGmail } from './gmail/create-stand-in-gmail.ts';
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

// Before Google does what a request asks for, or after.
type SilentWhen = 'after' | 'before';

export interface StandInGoogle {
  // Where it listens. Each real address is a path of this one.
  readonly url: string;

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

  readonly gmail: StandInGmail;
  readonly calendar: StandInCalendar;
  readonly drive: StandInDrive;
  readonly hooks: {
    // Runs before each request to an API is answered.
    onRequest: (request: StandInRequest) => Promise<void>;

    // Whether no answer comes to the request: Google never heard it, or did what it asks for. nixie
    // then hears nothing until it gives up.
    isSilent: (request: Pick<StandInRequest, 'address' | 'method'>, when: SilentWhen) => boolean;
  };

  // Returns once no request is out, and says whether any was.
  readonly waitForAnswers: () => Promise<boolean>;
  readonly stop: () => Promise<void>;
}

// A Google on loopback, with its own page, its token site and the APIs that nixie uses. Each real
// address is a path of it, such as /oauth2.googleapis.com/token.
export function startStandInGoogle(): StandInGoogle {
  const requests: StandInRequest[] = [];
  const gmail = createStandInGmail();
  const calendar = createStandInCalendar();
  const drive = createStandInDrive();

  // The first that knows an address answers it.
  const apis: readonly StandInAPI[] = [
    gmail.answer,
    calendar.api,
    drive.api,
    (request) => answerDocs(drive, request),
    (request) => answerSheets(drive, request),
    answerProbe,
  ];

  const offAPIs = new Set<Permission>();
  const answers = new Map<string, () => Response | Promise<Response>>();
  const codes = new Map<string, Consent & { readonly scopes: readonly string[] }>();
  const refreshTokens = new Map<string, Grant>();
  const accessTokens = new Map<string, Grant>();

  const hooks: StandInGoogle['hooks'] = {
    onRequest: () => Promise.resolve(),
    isSilent: () => false,
  };

  const next: { consent: Consent | null; count: number } = { consent: null, count: 0 };

  const out = new Set<Promise<unknown>>();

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

    const request: StandInRequest = {
      method: sent.method,
      address,
      query: url.searchParams,
      headers: new Headers(sent.headers),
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

    const answer = await answerAPI(request, accessTokens.get(token) ?? null);

    return answer;
  };

  const site = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: answerRequest });

  const stack = new AsyncDisposableStack();

  stack.defer(() => site.stop(true));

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
    url: site.url.href,
    network: {
      localOrigins: new Set(),
      fetch: async (pass, url, init = {}) => {
        const checked = checkNetworkPass(pass, url);
        const { secret, maxBytes, ...plain } = init;

        invariant(secret === undefined, 'a secret is put in place before the way out');

        const signal = AbortSignal.any([checked.signal, ...(plain.signal ? [plain.signal] : [])]);
        const asked = { method: plain.method ?? 'GET', address: url.replace(/\?.*$/u, '') };

        if (hooks.isSilent(asked, 'before')) {
          return waitForEnd(signal);
        }

        const sending = send(url, { ...plain, signal });

        out.add(sending);

        try {
          const reply = await sending;

          if (!hooks.isSilent(asked, 'after')) {
            checked.noteHeard();

            return reply;
          }
        } finally {
          out.delete(sending);
        }

        return waitForEnd(signal);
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
    gmail,
    calendar,
    drive,
    hooks,
    waitForAnswers: async () => {
      const wasOut = out.size > 0;

      while (out.size > 0) {
        await Promise.allSettled(out);
      }

      return wasOut;
    },
    stop: stack.disposeAsync.bind(stack),
  };
}

// Hears nothing until whoever asks gives up.
function waitForEnd(signal: AbortSignal): Promise<never> {
  const ended = Promise.withResolvers<never>();

  signal.addEventListener('abort', () => {
    ended.reject(signal.reason);
  });

  return ended.promise;
}
