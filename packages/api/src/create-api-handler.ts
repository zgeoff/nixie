import { HANDLER_ERROR_STATUS_MAP, clientHeaderName, liveStreamTiming } from '@heynixie/contract';
import { ORPCError } from '@orpc/server';
import { RPCHandler } from '@orpc/server/fetch';
import { createActivityProcedures } from './activity/create-activity-procedures.ts';
import { apiImplementer } from './api-implementer.ts';
import { createApprovalProcedures } from './approvals/create-approval-procedures.ts';
import { createConversationProcedures } from './conversation/create-conversation-procedures.ts';
import { createLiveHub } from './live/create-live-hub.ts';
import { createLiveProcedures } from './live/create-live-procedures.ts';
import { toLiveEvent } from './live/to-live-event.ts';
import type { APIHandler, APIPorts, RequestContext } from './types.ts';

const procedureMethods: ReadonlySet<string> = new Set(['POST']);

// Every procedure calls through the owner's granted client, so the API keeps no words and no table.
export function createAPIHandler(ports: APIPorts): APIHandler {
  const hub = createLiveHub();

  const router = apiImplementer.router({
    conversation: createConversationProcedures(ports, hub),
    live: createLiveProcedures(ports, hub),
    activity: createActivityProcedures(ports),
    approvals: createApprovalProcedures(ports, hub),
  });

  // oRPC leaves a GET to a procedure unmatched, so it would answer as an unknown path. Match every
  // method, and refuse any but POST with METHOD_NOT_SUPPORTED and 405 before the input is read.
  const handler = new RPCHandler<RequestContext>(router, {
    allowMethods: () => true,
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
    async answerRequest(request) {
      // A cross-site form cannot send a custom header, so a call without one runs nothing.
      if ((request.headers.get(clientHeaderName) ?? '') === '') {
        return new Response('the client header is missing', { status: 403 });
      }

      const result = await handler.handle(request, {
        context: { actor: ports.authorize(request) },
        prefix: '/rpc',
      });

      return result.matched ? result.response : new Response('not found', { status: 404 });
    },
    writeUpdate(update) {
      const event = toLiveEvent(update, ports.threadID);

      if (event !== null) {
        hub.send(event);
      }
    },
  };
}
