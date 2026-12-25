// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import { HANDLER_ERROR_STATUS_MAP, clientHeaderName, liveStreamTiming } from '@heynixie/contract';
import { ORPCError } from '@orpc/server';
import { RPCHandler } from '@orpc/server/fetch';
import { ResponseHeadersPlugin } from '@orpc/server/plugins';
import { CONNECT_PATH, answerConnection } from './connections/answer-connection.ts';
import { createConnectionLives } from './connections/create-connection-lives.ts';
import { createTransportImplementer } from './create-transport-implementer.ts';
import { FILES_PATH, answerFile } from './files/answer-file.ts';
import { PAGES_PATH, answerFrame } from './frames/answer-frame.ts';
import { hubKey } from './live/hub-key.ts';
import { readLiveEvents } from './live/read-live-events.ts';
import { createOperationProcedures } from './operations/create-operation-procedures.ts';
import { createTurns } from './operations/create-turns.ts';
import { answerSignInReturn } from './returns/answer-sign-in-return.ts';
import { SIGN_IN_RETURN_PATH } from './returns/constants.ts';
import { createPasskeyProcedures } from './sessions/create-passkey-procedures.ts';
import { createSessionProcedures } from './sessions/create-session-procedures.ts';
import { readSignIn } from './sessions/read-sign-in.ts';
import { writeCheckFailure } from './sessions/write-check-failure.ts';
import type { HTTPTransport, HTTPTransportOptions, RequestContext, SessionPort } from './types.ts';
import { writeRequestFailure } from './write-request-failure.ts';

// A page on screen sends this every minute with nobody at it, so it keeps no session alive.
const SHOW_PATH = '/rpc/live/show';

const procedureMethods: ReadonlySet<string> = new Set(['POST']);

// The HTTP transport over each caller's own capability: the generic wire of act, list and follow, and
// the session's sign-in and sign-out. It keeps no words and no table of its own.
export function createHTTPTransport(ports: HTTPTransportOptions): HTTPTransport {
  const hub = ports.live[hubKey];
  const lives = createConnectionLives();
  const turns = createTurns();
  const implementer = createTransportImplementer(ports.signedIn);

  const router = implementer.router({
    session: {
      ...createSessionProcedures(implementer, ports),
      ...createPasskeyProcedures(implementer, ports, turns),
    },
    operations: createOperationProcedures(implementer, ports, turns),
    live: {
      follow: implementer.forSession.live.follow.handler(async function* followLive(options) {
        const session = options.context.session;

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

      show: implementer.forSession.live.show.handler((options) => {
        const session = options.context.session;
        const isShown = hub.show({ ...options.input, sessionID: session.sessionID }, ports);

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
      const pathname = new URL(request.url).pathname;

      // A frame can't send the client header, and its page's own ticket is its permission.
      if (pathname.startsWith(PAGES_PATH)) {
        return answerFrame(ports, request);
      }

      // An outside service sends the browser here, with no header of nixie's.
      if (pathname === SIGN_IN_RETURN_PATH) {
        return answerSignInReturn(request);
      }

      if (pathname.startsWith(CONNECT_PATH)) {
        return new Response('open this address as a WebSocket', {
          status: 426,
          headers: { connection: 'upgrade', upgrade: 'websocket' },
        });
      }

      // A cross-site form cannot send a custom header, so a call without one runs nothing.
      if ((request.headers.get(clientHeaderName) ?? '') === '') {
        return new Response('the client header is missing', { status: 403 });
      }

      const use = pathname === SHOW_PATH ? 'open' : 'call';

      const signIn = await readSignIn(request, ports, use);

      if (signIn.kind === 'failed') {
        writeCheckFailure(ports.log, signIn);
      }

      if (pathname.startsWith(FILES_PATH)) {
        return answerFile(ports, signIn, request);
      }

      const result = await handler.handle(request, {
        context: { request, uncheckedSignIn: signIn },
        prefix: '/rpc',
      });

      return result.matched ? result.response : new Response('not found', { status: 404 });
    },
    answerConnection: (request, accept) => answerConnection(ports, lives, request, accept),
    stop() {
      hub.stop();
      lives.stop();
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
