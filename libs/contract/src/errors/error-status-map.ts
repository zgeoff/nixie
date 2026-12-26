import { COMMON_ERROR_STATUSES } from '@orpc/client';
import type { contract } from '../contract/contract.ts';

type DeclaredCode<T> = T extends { '~orpc': { errorMap: infer TErrorMap } }
  ? keyof TErrorMap & string
  : T extends object
    ? { [K in keyof T]: DeclaredCode<T[K]> }[keyof T]
    : never;

const declaredStatuses = {
  ENROLMENT_CODE_INVALID: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CLIENT_ACTION_ID_REUSED: 409,
  NOT_DONE: 409,
  NOT_A_FILE: 422,
  SESSION_LOCKED: 423,
  STOPPED: 503,
} satisfies Record<DeclaredCode<typeof contract>, number>;

// oRPC answers 400 for a code that the status map of its handler leaves out.
export const ERROR_STATUS_MAP: Readonly<Record<string, number>> = {
  ...COMMON_ERROR_STATUSES,
  ...declaredStatuses,
};
