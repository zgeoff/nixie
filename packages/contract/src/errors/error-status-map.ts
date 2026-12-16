import { COMMON_ERROR_STATUSES } from '@orpc/client';
import type { contract } from '../contract/contract.ts';

type DeclaredCode<T> = T extends { '~orpc': { errorMap: infer TErrorMap } }
  ? keyof TErrorMap & string
  : T extends object
    ? { [K in keyof T]: DeclaredCode<T[K]> }[keyof T]
    : never;

const declaredStatuses = {
  INVALID: 400,
  UNAUTHORIZED: 401,
  DENIED: 403,
  NOT_FOUND: 404,
  CLIENT_ACTION_ID_REUSED: 409,
  CLOSED: 409,
  HELD: 409,
  STOPPED: 503,
} satisfies Record<DeclaredCode<typeof contract>, number>;

// oRPC answers 400 for a code that the status map of its handler leaves out.
export const ERROR_STATUS_MAP: Readonly<Record<string, number>> = {
  ...COMMON_ERROR_STATUSES,
  ...declaredStatuses,
};
