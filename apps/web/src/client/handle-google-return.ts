import type { ContractClient, LinkFetch } from '@heynixie/contract';
import {
  buildRPCLink,
  clientHeaderName,
  mcpSignInStatePrefix,
  sessionCookieName,
} from '@heynixie/contract';
import { ORPCError, createORPCClient } from '@orpc/client';
import { toExactOptional } from '@zgeoff/std';
import { z } from 'zod';
import { buildForwardHeaders } from './build-forward-headers';
import { handleMcpReturn } from './handle-mcp-return';
import { renderReturnError } from './render-return-error';
import { renderReturnFeatureOff } from './render-return-feature-off';

export const googleReturnPath = '/connections/google/return';
const returnHeaders = { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } as const;

// Finishes a consent that Google sent the browser back from, as the browser's own session. A state
// that starts with the MCP prefix is the sign-in of an MCP server. Nothing here logs the URL, which
// holds the state and the code.
export async function handleGoogleReturn(
  apiURL: string,
  request: Request,
  send?: LinkFetch,
): Promise<Response> {
  const query = new URL(request.url).searchParams;

  if (query.get('state')?.startsWith(mcpSignInStatePrefix) === true) {
    return handleMcpReturn(apiURL, request, send);
  }

  const sessionToken = new Bun.CookieMap(request.headers.get('cookie') ?? '').get(
    sessionCookieName,
  );

  const linkOptions = toExactOptional({
    baseURL: apiURL,
    fetch: send,
    headers: { ...buildForwardHeaders(sessionToken ?? undefined), [clientHeaderName]: 'web' },
  });

  const client = createORPCClient<ContractClient>(buildRPCLink(linkOptions));

  try {
    const nixie = await client.nixie.read();

    if (!nixie.features.includes('google')) {
      return renderReturnFeatureOff('google');
    }
  } catch (error) {
    // nixie.read needs a session, so a browser with none cannot learn whether the feature is on. The
    // page that it gets says so, and a signed-in visit shows the error of the return.
    if (error instanceof ORPCError && error.code === 'UNAUTHORIZED') {
      return renderReturnFeatureOff('google');
    }

    return toReturnErrorResponse(error);
  }

  const state = query.get('state');

  if (state === null || state === '') {
    return renderReturnError(400, 'CONSENT_NOT_FOUND', null);
  }

  try {
    const finished = await client.connections.finishConsent({
      state,
      code: query.get('code'),
      error: query.get('error'),
    });

    return new Response(null, {
      status: 303,
      headers: { ...returnHeaders, location: `/settings/connections/${finished.connection}` },
    });
  } catch (error) {
    // The sign-in of a new connection needs a tap that no window covers, or a passkey that is not
    // set up yet. The consent is still there, so the page that asks for the tap gets the state and
    // the code in a fragment, which no server or log ever sees, and says what to set up.
    if (
      error instanceof ORPCError &&
      (error.code === 'PASSKEY_REQUIRED' || error.code === 'NO_PASSKEY')
    ) {
      return toTapResponse(state, query.get('code'));
    }

    return toReturnErrorResponse(error);
  }
}

const providerErrorSchema = z.object({ providerError: z.string().nullable() });

function toReturnErrorResponse(error: unknown): Response {
  if (!(error instanceof ORPCError)) {
    return renderReturnError(502, 'API_UNREACHABLE', null);
  }

  const providerError = providerErrorSchema.safeParse(error.data);
  const reported = providerError.success ? providerError.data.providerError : null;

  return renderReturnError(400, String(error.code), reported);
}

function toTapResponse(state: string, code: string | null): Response {
  const fragment = new URLSearchParams({ state, ...(code === null ? {} : { code }) });

  return new Response(null, {
    status: 303,
    headers: { ...returnHeaders, location: `/settings/connections/finish#${fragment.toString()}` },
  });
}
