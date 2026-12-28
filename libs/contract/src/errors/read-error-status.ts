import { ORPCError, ResponseError } from '@orpc/client';
import { z } from 'zod';
import { ERROR_STATUS_MAP } from './error-status-map.ts';

const failedResponseSchema = z.object({ status: z.number().int().min(400).max(599) });

// An oRPC error holds no HTTP status. The link sets the answer it decoded the error from as the
// error's cause, and throws an answer that is no oRPC answer as that error itself. An error that
// arrived inside an event stream has no answer of its own, so it reads as its code's status.
export function readErrorStatus(error: unknown): number | undefined {
  if (error instanceof ResponseError) {
    return error.response.status;
  }

  if (error instanceof Error && error.cause instanceof ResponseError) {
    return error.cause.response.status;
  }

  if (error instanceof ORPCError) {
    const code = String(error.code);

    if (code === 'MALFORMED_ORPC_ERROR_RESPONSE') {
      return failedResponseSchema.safeParse(error.data).data?.status;
    }

    return Object.hasOwn(ERROR_STATUS_MAP, code) ? ERROR_STATUS_MAP[code] : undefined;
  }

  return undefined;
}
