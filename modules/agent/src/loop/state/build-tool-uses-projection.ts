import type { FeatureKit, Projection } from '@heynixie/kernel';
import { TOOL_USE_ACTED } from '../constants.ts';
import type { LoopScope } from '../types.ts';
import type { LoopTables } from './types.ts';

// Lists the kind so the log takes it. Only a forget reads it, through the event's references, so no
// table holds it.
export function buildToolUsesProjection(kit: FeatureKit<LoopScope>): Projection<LoopTables> {
  return kit.projection({
    name: 'tool-uses',
    version: 1,
    kinds: [TOOL_USE_ACTED],
    reset: () => Promise.resolve(),
    apply: () => Promise.resolve(),
    forget: () => Promise.resolve(),
  });
}
