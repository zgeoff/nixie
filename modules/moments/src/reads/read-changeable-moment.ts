import { refuse } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { MOMENT_TYPE } from '../constants.ts';
import type { MomentRefusal } from '../operations/moment-refusal.ts';
import type { KeptMoment } from '../state/build-moment-items.ts';
import type { MomentParts, MomentScope } from '../types.ts';

export interface Refused {
  readonly kind: 'refused';
  readonly refusal: MomentRefusal;
}

export type MomentLookup = { readonly kind: 'found'; readonly moment: KeptMoment } | Refused;

export interface MomentTarget {
  readonly momentID: string;

  // The version that a change was made from. Left out, any will do.
  readonly version?: number;
}

// The moment at its current version, or why a change can't start from it.
export async function readChangeableMoment(
  tx: ReadTx<MomentScope>,
  parts: Pick<MomentParts, 'items'>,
  target: MomentTarget,
): Promise<MomentLookup> {
  const read = await parts.items.read(tx, { type: MOMENT_TYPE, id: target.momentID });

  return match(read)
    .returnType<MomentLookup>()
    .with({ kind: 'missing' }, { kind: 'forgotten' }, () => refuse({ kind: 'not-found' }))
    .with({ kind: 'damaged' }, () => refuse({ kind: 'damaged' }))
    .with({ kind: 'found' }, (found) =>
      target.version === undefined || target.version === found.item.version
        ? { kind: 'found', moment: found.item }
        : refuse({ kind: 'stale', version: found.item.version }),
    )
    .exhaustive();
}
