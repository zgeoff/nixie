import { buildLoopFeature } from './build-loop-feature.ts';
import type { ModelLoop } from './types.ts';

// The loop with no model: its transcript and operations stay readable, and no turn runs, so an
// install, an import or a host without a model needs no provider.
export function inactiveModelLoop(): ModelLoop {
  return buildLoopFeature(new Map(), () => []);
}
