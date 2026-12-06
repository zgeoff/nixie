import invariant from 'tiny-invariant';
import type { LinkTarget } from '../types';

interface LinkTargetInput {
  readonly note?: string;
  readonly memory?: string;
  readonly moment?: string;
  readonly event?: string;
}

// The one target that a call names. The tool's schema holds a call to exactly one of the four keys.
export function pickLinkTarget(input: LinkTargetInput): LinkTarget {
  if (input.note !== undefined) {
    return { note: input.note };
  }

  if (input.memory !== undefined) {
    return { memory: input.memory };
  }

  if (input.moment !== undefined) {
    return { moment: input.moment };
  }

  invariant(input.event !== undefined, 'the schema holds a call to exactly one target');

  return { event: input.event };
}
