import { HANDLER_ERROR_STATUS_MAP, liveStreamTiming } from '@heynixie/contract';
import type { Router } from '@orpc/server';
import { RPCHandler } from '@orpc/server/fetch';
import { ResponseHeadersPlugin } from '@orpc/server/plugins';
import type { APIRequestContext } from '../types';
import { buildMethodRefusal } from './build-method-refusal';

export function createAPIHandler(router: Router<APIRequestContext>): RPCHandler<APIRequestContext> {
  return new RPCHandler(router, {
    ...buildMethodRefusal<APIRequestContext>(),
    errorStatusMap: HANDLER_ERROR_STATUS_MAP,
    plugins: [new ResponseHeadersPlugin()],
    toFetchResponse: { eventStream: { keepAlive: { interval: liveStreamTiming.keepAliveMs } } },
  });
}
