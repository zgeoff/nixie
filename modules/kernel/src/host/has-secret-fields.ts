import type { AnyOperation } from '../types.ts';

export function hasSecretFields(operation: AnyOperation): boolean {
  return (operation.secret?.input?.length ?? 0) > 0 || (operation.secret?.output?.length ?? 0) > 0;
}
