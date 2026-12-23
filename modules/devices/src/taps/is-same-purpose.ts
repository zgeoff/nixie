import { P, match } from 'ts-pattern';
import type { TapPurpose } from '../types.ts';

// Whether a tap asked for one purpose serves another: the same act with the same input, or a new
// passkey both times.
export function isSamePurpose(asked: TapPurpose, given: TapPurpose): boolean {
  return match([asked, given])
    .with(
      [{ kind: 'act' }, { kind: 'act' }],
      ([first, second]) =>
        first.operation === second.operation && first.inputDigest === second.inputDigest,
    )
    .with([{ kind: 'add-passkey' }, { kind: 'add-passkey' }], () => true)
    .with([{ kind: P.string }, { kind: P.string }], () => false)
    .exhaustive();
}
