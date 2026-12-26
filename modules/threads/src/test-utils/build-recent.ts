import { typeKey } from '../messages/type-key.ts';
import type { AnyMessageType, Recent } from '../types.ts';

// What a new wait just missed, of the type given, for a test of its words that sets no wait.
export function buildRecent(declaredBy: AnyMessageType, value: Recent['value']): Recent {
  return { atMs: 0, type: 'garden.note', value, copies: [], [typeKey]: declaredBy };
}
