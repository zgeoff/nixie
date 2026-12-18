import type { ReadTransaction, SubjectRef } from '../core-tier/types.ts';
import { buildFeatureReadTx } from '../host/build-feature-read-tx.ts';
import { buildTxScope } from '../host/build-tx-scope.ts';
import type { InstalledOperation } from '../kernel-parts.ts';
import type { Actor } from '../types.ts';
import { checkApplied } from './apply-action.ts';
import { describeError } from './describe-error.ts';
import { pickRefusalSentence } from './pick-refusal-sentence.ts';
import type { ActDeps } from './types.ts';

export type Prechecked =
  | {
      readonly kind: 'refused';
      readonly refusal: unknown;
      readonly sentence?: string;

      // what the precheck read, which a forget of any of them follows to the stored refusal
      readonly reads: readonly SubjectRef[];
    }
  | { readonly kind: 'failed'; readonly reason: string };

interface PrecheckRequest {
  readonly installed: InstalledOperation;
  readonly actor: Actor;
  readonly value: unknown;
}

// Asks the operation whether the call can work at all, from the store as it stands. Null lets the
// call go on to the policy.
export async function runPrecheck(
  deps: ActDeps,
  tx: ReadTransaction,
  request: PrecheckRequest,
): Promise<Prechecked | null> {
  const installed = request.installed;

  if (installed.operation.precheck === undefined) {
    return null;
  }

  const reads: SubjectRef[] = [];

  const ftx = buildFeatureReadTx(
    tx,
    buildTxScope(
      { env: deps.env, log: deps.context.log, ids: deps.context.ids },
      {
        feature: installed.feature,
        actorID: request.actor.id,
        nowMs: deps.context.clock.now(),
        reads,
        writes: null,
      },
    ),
  );

  try {
    const refused = await installed.operation.precheck(request.value, ftx);

    if (refused === undefined) {
      return null;
    }

    const checked = checkApplied(installed, refused);

    return checked.kind === 'refused'
      ? {
          kind: 'refused',
          refusal: checked.refusal,
          ...pickRefusalSentence(installed, checked.refusal),
          reads,
        }
      : { kind: 'failed', reason: `the precheck of ${installed.name} returned a result` };
  } catch (error) {
    return {
      kind: 'failed',
      reason: `the precheck of ${installed.name} failed: ${describeError(error)}`,
    };
  }
}
