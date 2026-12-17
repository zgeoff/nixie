import invariant from 'tiny-invariant';
import type { Versioned, VersionsResult } from '../types.ts';

export interface Applied<Body> {
  readonly item: Versioned<Body>;
  readonly changeID: string;
}

// The applied item and its change, for a test that arranges a change it relies on.
export function getApplied<Body>(result: VersionsResult<Body>): Applied<Body> {
  invariant(result.kind === 'applied', () => `the change did not apply: ${result.kind}`);

  return { item: result.item, changeID: result.changeID };
}
