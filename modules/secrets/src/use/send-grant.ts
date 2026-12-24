import { SendRefusedError } from '@heynixie/kernel';
import type { Clock, FeatureNetwork } from '@heynixie/kernel';
import { toCleanError } from '../fetch/to-clean-error.ts';
import type { SecretScrub } from '../types.ts';
import { GrantFailureError } from './grant-failure-error.ts';
import type { GrantSite, GrantWork } from './types.ts';

export interface GrantPlan {
  readonly clock: Clock;
  readonly scrub: SecretScrub;
}

interface GrantRequest {
  readonly work: GrantWork;
  readonly token: Readonly<Record<string, string>>;
  readonly url: string;
  readonly runsWhileHeld: boolean;
  readonly signal: AbortSignal;

  // runs once nothing but the network stands between the token and the provider
  readonly beforeSend?: () => Promise<void>;
}

// What a provider answered, read in full within the time it has.
export interface GrantReply {
  readonly status: number;
  readonly isOK: boolean;

  // null when the body is no JSON
  readonly body: unknown;
}

// Posts a grant's token to its own provider, with the client's secret beside it. It goes only over
// HTTPS, and only to a site the user signed in with, whatever address a server names later.
export async function sendGrant(
  plan: GrantPlan,
  grant: GrantSite,
  request: GrantRequest,
): Promise<GrantReply> {
  const target = URL.parse(request.url);

  if (target?.protocol !== 'https:' || !grant.origins.includes(target.origin)) {
    throw new GrantFailureError('the account names a sign-in address that nixie may not use', {
      trouble: 'denied',
    });
  }

  const opened = await grant.openNetwork({
    work: request.work,
    origin: target.origin,
    runsWhileHeld: request.runsWhileHeld,
    signal: request.signal,
  });

  try {
    const [refused] = opened.refused;

    // Before anything is written, because a refused renewal replaced nothing.
    if (refused !== undefined) {
      throw new GrantFailureError(`nixie may not contact ${refused.origin}: ${refused.reason}`, {
        trouble: 'denied',
      });
    }

    return await postGrant({ ...plan, network: opened.network, grant }, target, request);
  } finally {
    opened.close();
  }
}

interface GrantPost extends GrantPlan {
  readonly network: FeatureNetwork;
  readonly grant: GrantSite;
}

async function postGrant(plan: GrantPost, target: URL, request: GrantRequest): Promise<GrantReply> {
  const grant = plan.grant;

  const client = await readClient(plan, grant, target, request.signal);

  const resource = grant.resource === undefined ? {} : { resource: grant.resource };
  const body = { ...request.token, ...resource, ...client };
  const isJSON = grant.format === 'json';
  const forms = Object.values(body).flatMap((value) => plan.scrub.buildForms(value));

  await request.beforeSend?.();

  const late = new AbortController();
  const answered = new AbortController();

  void abortWhenLate(plan.clock, late, answered.signal);

  try {
    const reply = await plan.network.fetch(target.href, {
      method: 'POST',
      headers: {
        'content-type': isJSON ? 'application/json' : 'application/x-www-form-urlencoded',
      },
      body: isJSON ? JSON.stringify(body) : new URLSearchParams(body).toString(),
      redirect: 'manual',
      signal: AbortSignal.any([request.signal, late.signal]),
    });

    const text = await reply.text();

    return { status: reply.status, isOK: reply.ok, body: parseJSONBody(text) };
  } catch (error) {
    const cleaned = toCleanError(error, forms);

    // the secret was removed or changed, or nixie is stopping, which says nothing of the provider
    if (request.signal.aborted) {
      throw cleaned;
    }

    if (cleaned instanceof SendRefusedError) {
      throw new GrantFailureError(cleaned.message, {
        canClear: cleaned.canClear,
        trouble: 'denied',
      });
    }

    throw new GrantFailureError(cleaned.message, {
      canClear: true,
      why: 'renewal-failed',
      trouble: 'no-answer',
    });
  } finally {
    answered.abort();
  }
}

async function readClient(
  plan: Pick<GrantPlan, 'scrub'>,
  grant: GrantSite,
  target: URL,
  signal: AbortSignal,
): Promise<Readonly<Record<string, string>>> {
  if (grant.clientSecret === undefined) {
    return { client_id: grant.clientID };
  }

  const client = await grant.clientSecret.read(signal);

  const mayRead = client.kind === 'present' && client.origins?.includes(target.origin) !== false;

  // Another of the provider's sites gets the client's ID alone.
  if (!mayRead && target.origin !== URL.parse(grant.tokenURL)?.origin) {
    return { client_id: grant.clientID };
  }

  // Without the secret, the token site could take a live sign-in for one that ended.
  if (client.kind !== 'present' || !mayRead) {
    throw new GrantFailureError('nixie holds no client secret for this account', {
      why: 'missing',
      trouble: 'refused',
    });
  }

  plan.scrub.add(client.value);

  return { client_id: grant.clientID, client_secret: client.value };
}

// How long a provider has to answer a token request, as v1 gave it.
const GRANT_TIMEOUT_MS = 30_000;

async function abortWhenLate(
  clock: Clock,
  late: AbortController,
  answered: AbortSignal,
): Promise<void> {
  await clock.sleep(GRANT_TIMEOUT_MS, answered);

  if (!answered.aborted) {
    late.abort(new Error(`the account service gave no answer within ${GRANT_TIMEOUT_MS} ms`));
  }
}

function parseJSONBody(text: string): unknown {
  try {
    const parsed: unknown = JSON.parse(text);

    return parsed;
  } catch {
    return null;
  }
}
