import type { AnyProcedureContract } from '@orpc/contract';
import { ERROR_STATUS_MAP } from '../contract/error-status-map';

// The HTTP status a procedure answers a code with, or nothing for a code it does not declare.
export function readDeclaredStatus(
  procedure: AnyProcedureContract,
  code: string,
): number | undefined {
  const errorMap: unknown = procedure['~orpc'].errorMap;

  return typeof errorMap === 'object' && errorMap !== null && Object.hasOwn(errorMap, code)
    ? ERROR_STATUS_MAP[code]
    : undefined;
}
