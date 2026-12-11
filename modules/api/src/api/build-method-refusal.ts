import type { Context } from '@orpc/server';
import { ORPCError } from '@orpc/server';
import type { RPCHandlerOptions } from '@orpc/server/fetch';

type MethodRefusal<T extends Context> = Required<
  Pick<RPCHandlerOptions<T>, 'allowMethods' | 'interceptors'>
>;

const procedureMethods: ReadonlySet<string> = new Set(['DELETE', 'PATCH', 'POST', 'PUT']);

// oRPC 2.0 leaves a GET to a procedure unmatched, so it would answer as a path no procedure owns.
// Match every method, and refuse each one that calls no procedure with METHOD_NOT_SUPPORTED and
// 405, before the request's input is read.
export function buildMethodRefusal<T extends Context>(): MethodRefusal<T> {
  return {
    allowMethods: () => true,
    interceptors: [
      (call) =>
        procedureMethods.has(call.request.method)
          ? call.next()
          : Promise.reject(new ORPCError('METHOD_NOT_SUPPORTED')),
    ],
  };
}
