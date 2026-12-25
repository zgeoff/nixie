import { invalid } from '@heynixie/kernel';
import type { InvalidInput } from '@heynixie/kernel';

export interface RetireDate {
  readonly retireAt?: number | null | undefined;
  readonly retireOn?: string | undefined;
}

export function findRetireIssue(input: RetireDate): InvalidInput | undefined {
  return input.retireAt !== undefined && input.retireOn !== undefined
    ? invalid('retireOn', 'pass retireAt or retireOn, not both')
    : undefined;
}
