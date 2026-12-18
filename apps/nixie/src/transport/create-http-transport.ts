import { HANDLER_ERROR_STATUS_MAP, clientHeaderName, liveStreamTiming } from '@heynixie/contract';
import { ORPCError } from '@orpc/server';
import { RPCHandler } from '@orpc/server/fetch';
import { ResponseHeadersPlugin } from '@orpc/server/plugins';
import { createConnectionRoute } from './connections/create-connection-route.ts';
import { createOperationProcedures } from './create-operation-procedures.ts';
import { FILES_PATH, answerFile } from './files/answer-file.ts';
import { createLiveHub } from './live/create-live-hub.ts';
import { readLiveEvents } from './live/read-live-events.ts';
import { PAGES_PATH, answerPage } from './pages/answer-page.ts';
import { createSessionProcedures } from './sessions/create-session-procedures.ts';
import { readSignIn } from './sessions/read-sign-in.ts';
import { requireCaller } from './sessions/require-caller.ts';
import { transportImplementer } from './transport-implementer.ts';
import type { HTTPTransport, RequestContext, TransportPorts } from './types.ts';

const procedureMethods: ReadonlySet<string> = new Set(['POST']);

// The HTTP transport over each session's capability: the generic wire of act, list and follow, and the
// session's sign-in and sign-out. It keeps no words and no table of its own.
export function createHTTPTransport(ports: TransportPorts): HTTPTransport {
  const hub = createLiveHub();

  const router = transportImplementer.router({
    session: createSessionProcedures(ports, hub),
    operations: createOperationProcedures(ports, hub),
    live: {
      follow: transportImplementer.live.follow.handler(async function* followLive(options) {
        const caller = requireCaller(options.context.signIn, options.errors);
        const afterSeq = pickAfterSeq(options.lastEventId, options.input.afterSeq);

        yield* readLiveEvents(
          ports,
          hub,
          {
            caller,
            afterSeq,
            previews: options.input.previews === true,
            signal: options.signal ?? new AbortController().signal,
          },
          options.errors,
        );
      }),
    },
  });

  // oRPC leaves a GET to a procedure unmatched, so it would answer as an unknown path. Match every
  // method, and refuse any but POST with METHOD_NOT_SUPPORTED and 405 before the input is read.
  const handler = new RPCHandler<RequestContext>(router, {
    allowMethods: () => true,
    plugins: [new ResponseHeadersPlugin<RequestContext>()],
    interceptors: [
      (call) =>
        procedureMethods.has(call.request.method)
          ? call.next()
          : Promise.reject(new ORPCError('METHOD_NOT_SUPPORTED')),
    ],
    errorStatuses: HANDLER_ERROR_STATUS_MAP,
    toFetchResponse: { eventStream: { keepAlive: { interval: liveStreamTiming.keepAliveMs } } },
  });

  return {
    ...createConnectionRoute(ports, hub),
    async answerRequest(request) {
      // A frame sends no session and no client header, so its route's own check is the whole check.
      if (new URL(request.url).pathname.startsWith(PAGES_PATH)) {
        return answerPage(ports.framePages, request);
      }

      // A cross-site form cannot send a custom header, so a call without one runs nothing.
      if ((request.headers.get(clientHeaderName) ?? '') === '') {
        return new Response('the client header is missing', { status: 403 });
      }

      const signIn = await readSignIn(request, ports.sessions);

      if (signIn.kind === 'failed') {
        ports.printFailure(`a session check failed: ${signIn.reason}`);
      }

      if (new URL(request.url).pathname.startsWith(FILES_PATH)) {
        return answerFile(ports.files, signIn, request);
      }

      const result = await handler.handle(request, {
        context: { request, signIn },
        prefix: '/rpc',
      });

      return result.matched ? result.response : new Response('not found', { status: 404 });
    },
    writePreview(preview) {
      hub.sendPreview(preview);
    },
  };
}

// The SSE last event ID wins, as a client resuming sends it; it is the seq of the last event seen.
function pickAfterSeq(
  lastEventID: string | undefined,
  afterSeq: number | undefined,
): number | null {
  if (lastEventID !== undefined && /^\d+$/u.test(lastEventID)) {
    return Number(lastEventID);
  }

  return afterSeq ?? null;
}
