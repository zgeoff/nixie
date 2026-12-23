import { CREDENTIAL_STAND_IN } from '../constants.ts';
import type { ProviderProfile, SendRequest } from '../types.ts';
import { makeStrictFetch } from './make-strict-fetch.ts';

export interface BrokerPlan {
  readonly profile: ProviderProfile;

  // Reads the credential at each request, so a rotated key file takes effect without a restart.
  readonly readSecret: () => Promise<string>;
  readonly send: SendRequest;

  // Cuts the credential out of what the provider sends back, before the guest reads it.
  readonly scrubReply: (reply: Response, secret: string, method: string) => Response;
}

// The host half of the credential: it sends only to the profile's base URL, never follows a
// redirect, and swaps the guest's stand-in for the real secret in the one header that carries it.
// A request that carries no stand-in there is refused, so the secret can't land anywhere else.
export function makeBrokerSend(plan: BrokerPlan): SendRequest {
  const base = new URL(plan.profile.baseURL);

  const basePath = base.pathname.replace(/\/+$/u, '');
  const header = pickSecretHeader(plan.profile);
  const send = makeStrictFetch(plan.send);

  return async (url, init) => {
    const target = new URL(url);

    if (target.origin !== base.origin || !isUnderPath(target.pathname, basePath)) {
      throw new Error(
        `the broker refused a request to ${target.origin}${target.pathname}, outside the profile's base URL`,
      );
    }

    const headers = new Headers(init.headers);

    const carried = headers.get(header) ?? '';

    if (!carried.includes(CREDENTIAL_STAND_IN)) {
      throw new Error(
        `the broker refused a request with no credential stand-in in its ${header} header`,
      );
    }

    const secret = await plan.readSecret();

    const value = header === 'authorization' ? `Bearer ${secret}` : secret;

    headers.set(header, value);

    const reply = await send(url, { ...init, headers, redirect: 'manual' });

    return plan.scrubReply(reply, secret, init.method ?? 'GET');
  };
}

// The Messages API takes an API key in x-api-key; a plan login and the Responses API take a
// bearer token.
function pickSecretHeader(profile: ProviderProfile): 'x-api-key' | 'authorization' {
  return profile.api === 'anthropic-messages' && profile.credential.kind === 'api_key'
    ? 'x-api-key'
    : 'authorization';
}

function isUnderPath(pathname: string, basePath: string): boolean {
  return basePath === '' || pathname === basePath || pathname.startsWith(`${basePath}/`);
}
