import { COMMON_ERROR_STATUSES } from '@orpc/client';
import type { contract } from '../contract/contract.ts';

type DeclaredCode<T> = T extends { '~orpc': { errorMap: infer TErrorMap } }
  ? keyof TErrorMap & string
  : T extends object
    ? { [K in keyof T]: DeclaredCode<T[K]> }[keyof T]
    : never;

const declaredStatuses = {
  ENROLMENT_CODE_INVALID: 400,
  INVALID: 400,
  UNAUTHORIZED: 401,
  DENIED: 403,
  NOT_FOUND: 404,
  FILE_NOT_FOUND: 404,
  SESSION_NOT_FOUND: 404,
  CARD_STALE: 409,
  CLIENT_ACTION_ID_REUSED: 409,
  CLOSED: 409,
  HELD: 409,
  NOT_ACTIVE: 409,
  PINNED_CORE_FULL: 409,
  STALE_VERSION: 409,
  UNTIL_PASSED: 409,
  WRONG_STATE: 409,
  FILE_DAMAGED: 422,
  UNAVAILABLE: 501,
  STOPPED: 503,
} satisfies Record<DeclaredCode<typeof contract>, number>;

// oRPC answers 400 for a code that the status map of its handler leaves out.
export const ERROR_STATUS_MAP: Readonly<Record<string, number>> = {
  ...COMMON_ERROR_STATUSES,
  ...declaredStatuses,
};
