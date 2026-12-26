import invariant from 'tiny-invariant';
import type { ForgetInput } from '../schema/forget-input.ts';

// The one thing that a forget names.
export type ForgetTarget =
  | { readonly kind: 'message'; readonly messageID: string }
  | { readonly kind: 'call'; readonly actionID: string };

export function pickForgetTarget(input: ForgetInput): ForgetTarget {
  if (input.actionID !== undefined) {
    return { kind: 'call', actionID: input.actionID };
  }

  invariant(input.messageID !== undefined, 'the schema takes one ID');

  return { kind: 'message', messageID: input.messageID };
}
