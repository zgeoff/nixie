import { holdRefusals } from './hold-refusals';

export function isHoldRefusal(error: unknown): boolean {
  return typeof error === 'object' && error !== null && holdRefusals.has(error);
}
