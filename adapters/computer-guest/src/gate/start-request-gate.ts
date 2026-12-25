import { ignoreRejection, toSettledResult } from '@zgeoff/std';
import type { BrowserContext, CDPSession } from 'playwright-core';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { pickPausedVerdict } from './pick-paused-verdict.ts';
import type { GateOptions, GateRefusal, LeavingRequest, RequestGate } from './types.ts';

interface HeldForms {
  hasKept: boolean;
}

// Holds each request until it was scanned, and again for each redirect. The hold of the whole
// browser's session sees a new tab's first request, and the cookies. A WebSocket, a WebRTC call and
// a page that Chromium loads ahead pass no hold, so the launch turns each of them off.
export async function startRequestGate(
  context: BrowserContext,
  options: GateOptions,
): Promise<RequestGate> {
  const browser = context.browser();

  invariant(browser, 'a launched Chromium has a browser');

  const session = await browser.newBrowserCDPSession();

  const refusals = new Map<string, GateRefusal>();
  const formHolds = new Map<string, HeldForms>();

  session.on('Fetch.requestPaused', (paused) => {
    ignoreRejection(
      settleRequest({ context, session, options, refusals, formHolds }, paused),
      'the browser has closed',
    );
  });

  // Chromium never shows the request that answers a password prompt, so no prompt is ever answered.
  session.on('Fetch.authRequired', (asked) => {
    ignoreRejection(
      session.send('Fetch.continueWithAuth', {
        requestId: asked.requestId,
        authChallengeResponse: { response: 'CancelAuth' },
      }),
      'the browser has closed',
    );
  });

  await session.send('Fetch.enable', {
    patterns: [{ urlPattern: '*', requestStage: 'Request' }],
    handleAuthRequests: true,
  });

  return {
    takeRefusal: (frameID) => {
      const refusal = refusals.get(frameID) ?? null;

      refusals.delete(frameID);

      return refusal;
    },
    holdForms: (frameID) => {
      const held: HeldForms = { hasKept: false };

      formHolds.set(frameID, held);

      return {
        hasKept: () => held.hasKept,
        release: () => {
          formHolds.delete(frameID);
        },
      };
    },
  };
}

interface PausedPayload {
  readonly requestId: string;
  readonly frameId: string;
  readonly resourceType: string;
  readonly request: {
    readonly url: string;
    readonly method: string;
    readonly headers: Readonly<Record<string, string>>;
    readonly hasPostData?: boolean;
    readonly postDataEntries?: readonly { readonly bytes?: string }[];
  };
}

interface OpenGate {
  readonly context: BrowserContext;
  readonly session: CDPSession;
  readonly options: GateOptions;
  readonly refusals: Map<string, GateRefusal>;

  // by the frame
  readonly formHolds: Map<string, HeldForms>;
}

async function settleRequest(gate: OpenGate, paused: PausedPayload): Promise<void> {
  const isPageLoad = paused.resourceType === 'Document';
  const forms = isPageLoad ? gate.formHolds.get(paused.frameId) : undefined;

  // before anyone hears of the request, because it never leaves
  if (forms !== undefined && paused.request.method !== 'GET') {
    forms.hasKept = true;

    await failRequest(gate.session, paused.requestId);

    return;
  }

  const checked = await toSettledResult(checkRequest(paused, gate.options));

  const refusal = checked.status === 'fulfilled' ? checked.value : 'scan';

  if (isPageLoad) {
    gate.refusals.delete(paused.frameId);
  }

  if (refusal === null) {
    await gate.session.send('Fetch.continueRequest', {
      requestId: paused.requestId,

      headers: await readSentHeaders(gate.context, paused.request),
    });

    return;
  }

  if (isPageLoad) {
    gate.refusals.set(paused.frameId, refusal);
  }

  await failRequest(gate.session, paused.requestId);
}

async function failRequest(session: CDPSession, requestID: string): Promise<void> {
  await session.send('Fetch.failRequest', {
    requestId: requestID,
    errorReason: 'BlockedByClient',
  });
}

async function checkRequest(
  paused: PausedPayload,
  options: GateOptions,
): Promise<GateRefusal | null> {
  const request = paused.request;

  const verdict = pickPausedVerdict({
    url: request.url,
    method: request.method,
    headers: request.headers,
    hasBody: request.hasPostData === true,
    bodyParts: (request.postDataEntries ?? []).map((entry) => entry.bytes),
  });

  const refusal = await match(verdict)
    .with({ kind: 'local' }, () => null)
    .with({ kind: 'unreadable' }, () => {
      options.log('a request was kept in: unreadable');

      return 'scan' as const;
    })
    .with({ kind: 'leaving' }, (leaving) =>
      checkLeaving(leaving.request, leaving.isEncrypted, options),
    )
    .exhaustive();

  return refusal;
}

async function checkLeaving(
  request: LeavingRequest,
  isEncrypted: boolean,
  options: GateOptions,
): Promise<GateRefusal | null> {
  if (options.hasTypedValue()) {
    const refusal = await options.checkRequest({
      url: request.url,
      text: `${request.headers}\r\n\r\n${request.body}`,
    });

    if (refusal !== null) {
      options.log('a request was kept in while a typed value was on a page');

      return 'scan';
    }
  }

  // the proxy itself scans a request that it can read
  const rule = isEncrypted ? await options.scan(request) : null;

  if (rule === null) {
    return null;
  }

  options.log(`a request was kept in by the scan: ${rule}`);

  return 'scan';
}

interface SentHeader {
  readonly name: string;
  readonly value: string;
}

// Chromium adds the cookies again when it goes on, unless the request names its own. So a request
// names the ones that were scanned, and names none when a page set its first one after the scan.
async function readSentHeaders(
  context: BrowserContext,
  request: PausedPayload['request'],
): Promise<SentHeader[]> {
  const sent = Object.entries(request.headers).map(([name, value]) => ({ name, value }));

  if (sent.some((header) => header.name.toLowerCase() === 'cookie')) {
    return sent;
  }

  const cookies = await context.cookies(request.url);

  return cookies.length === 0 ? sent : [...sent, { name: 'Cookie', value: '' }];
}
