import { invalid } from '@heynixie/kernel';
import type { InvalidInput } from '@heynixie/kernel';
import type { Target } from './target-input.ts';

export function findTargetIssue(target: Target): InvalidInput | undefined {
  return (target.widgetID === undefined) === (target.instanceID === undefined)
    ? invalid([], 'give widgetID or instanceID, and not both')
    : undefined;
}
