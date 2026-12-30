import { pickField } from '../utils/pick-field.ts';
import type { OfferedRule } from './find-rule-offer.ts';

const RULINGS: ReadonlySet<unknown> = new Set(['allow', 'ask', 'deny']);

export function isOfferedRule(value: unknown): value is OfferedRule {
  return typeof pickField(value, 'name') === 'string' && RULINGS.has(pickField(value, 'ruling'));
}
