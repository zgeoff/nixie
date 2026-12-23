// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import { HANDLER_ERROR_STATUS_MAP, clientHeaderName, liveStreamTiming } from '@heynixie/contract';
import { ORPCError } from '@orpc/server';
import { RPCHandler } from '@orpc/server/fetch';
import { ResponseHeadersPlugin } from '@orpc/server/plugins';
import { FILES_PATH, answerFile } from './files/answer-file.ts';
import { hubKey } from './live/hub-key.ts';
import { readLiveEvents } from './live/read-live-events.ts';
import { createOperationProcedures } from './operations/create-operation-procedures.ts';
import { createSessionProcedures } from './sessions/create-session-procedures.ts';
import { readSignIn } from './sessions/read-sign-in.ts';
import { requireSession } from './sessions/require-session.ts';
import { writeCheckFailure } from './sessions/write-check-failure.ts';
import { transportImplementer } from './transport-implementer.ts';
import type { HTTPTransport, HTTPTransportOptions, RequestContext, SessionPort } from './types.ts';
import { writeRequestFailure } from './write-request-failure.ts';

const procedureMethods: ReadonlySet<string> = new Set(['POST']);

// The HTTP transport over each caller's own capability: the generic wire of act, list and follow, and
// the session's sign-in and sign-out. It keeps no words and no table of its own.
export function createHTTPTransport(ports: HTTPTransportOptions): HTTPTransport {
  const hub = ports.live[hubKey];

  const router = transportImplementer.router({
    session: createSessionProcedures(ports),
    operations: createOperationProcedures(ports),
    live: {
      follow: transportImplementer.live.follow.handler(async function* followLive(options) {
        const session = requireSession(options.context.signIn, options.errors);

        // Only the user's own browser hears of everything. A wall screen shows its own page.
        if (!hasFeed(ports.signedIn, session.sessionKind)) {
          throw options.errors.FORBIDDEN();
        }

        const afterSeq = pickAfterSeq(options.lastEventId, options.input.afterSeq);

        try {
          yield* readLiveEvents(
            ports,
            hub,
            {
              session,
              afterSeq,
              previews: options.input.previews === true,
              signal: options.signal ?? new AbortController().signal,
            },
            options.errors,
          );
        } catch (error) {
          // The interceptor below hears of nothing that fails once the feed is open.
          writeRequestFailure(ports.log, error, options.signal);
          throw error;
        }
      }),

      show: transportImplementer.live.show.handler((options) => {
        const session = requireSession(options.context.signIn, options.errors);
        const isShown = hub.show({ ...options.input, sessionID: session.sessionID });

        if (!isShown) {
          throw options.errors.NOT_FOUND();
        }

        return {};
      }),
    },
  });

  // oRPC leaves a GET to a procedure unmatched, so it would answer as an unknown path. Match every
  // method, and refuse any but POST with METHOD_NOT_SUPPORTED and 405 before the input is read.
  const handler = new RPCHandler<RequestContext>(router, {
    allowMethods: () => true,
    plugins: [new ResponseHeadersPlugin<RequestContext>()],
    interceptors: [
      async (call) => {
        try {
          return await call.next();
        } catch (error) {
          writeRequestFailure(ports.log, error, call.request.signal);
          throw error;
        }
      },
      (call) =>
        procedureMethods.has(call.request.method)
          ? call.next()
          : Promise.reject(new ORPCError('METHOD_NOT_SUPPORTED')),
    ],
    errorStatuses: HANDLER_ERROR_STATUS_MAP,
    toFetchResponse: { eventStream: { keepAlive: { interval: liveStreamTiming.keepAliveMs } } },
  });

  return {
    async answerRequest(request) {
      // A cross-site form cannot send a custom header, so a call without one runs nothing.
      if ((request.headers.get(clientHeaderName) ?? '') === '') {
        return new Response('the client header is missing', { status: 403 });
      }

      const signIn = await readSignIn(request, ports);

      if (signIn.kind === 'failed') {
        writeCheckFailure(ports.log, signIn);
      }

      if (new URL(request.url).pathname.startsWith(FILES_PATH)) {
        return answerFile(ports, signIn, request);
      }

      const result = await handler.handle(request, {
        context: { request, signIn },
        prefix: '/rpc',
      });

      return result.matched ? result.response : new Response('not found', { status: 404 });
    },
    stop() {
      hub.stop();
    },
  };
}

function hasFeed(signedIn: SessionPort, sessionKind: string): boolean {
  return signedIn.sessionKinds.some((kind) => kind.name === sessionKind && kind.hasFeed === true);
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
