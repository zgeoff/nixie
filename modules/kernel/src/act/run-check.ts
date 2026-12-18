import invariant from 'tiny-invariant';
import type { ReadTransaction, SubjectRef } from '../core-tier/types.ts';
import { buildFeatureReadTx } from '../host/build-feature-read-tx.ts';
import { buildTxScope } from '../host/build-tx-scope.ts';
import type { InstalledOperation } from '../kernel-parts.ts';
import type { Actor, InvalidInput, Issue } from '../types.ts';
import { checkApplied } from './apply-action.ts';
import { describeError } from './describe-error.ts';
import { pickRefusalSentence } from './pick-refusal-sentence.ts';
import type { ActDeps } from './types.ts';

export type Checked =
  | { readonly kind: 'invalid'; readonly issues: readonly Issue[] }
  | {
      readonly kind: 'refused';
      readonly refusal: unknown;
      readonly sentence?: string;

      // what the check read, which a forget of any of them follows to the stored refusal
      readonly reads: readonly SubjectRef[];
    }
  | { readonly kind: 'failed'; readonly reason: string };

interface CheckRequest {
  readonly installed: InstalledOperation;
  readonly actor: Actor;
  readonly cause: readonly SubjectRef[];
  readonly value: unknown;
}

// Asks the operation whether the action can work at all, from the store as it stands. Null lets the
// action go on to the policy.
export async function runCheck(
  deps: ActDeps,
  tx: ReadTransaction,
  request: CheckRequest,
): Promise<Checked | null> {
  const installed = request.installed;
  const inputChecks = deps.context.inputChecks;

  if (installed.operation.check === undefined && inputChecks.length === 0) {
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

  const action = { actor: request.actor, cause: request.cause };

  try {
    for (const checkInput of inputChecks) {
      const issues = await checkInput({
        schema: installed.operation.input,
        value: request.value,
        tx: { wired: ftx.wired, action },
      });

      if (issues.length > 0) {
        return toInvalid(issues);
      }
    }

    const found = await installed.operation.check?.(request.value, { ...ftx, action });

    if (found === undefined) {
      return null;
    }

    if (!('kind' in found)) {
      return found.length === 0 ? null : toInvalid(found);
    }

    if (found.kind === 'invalid') {
      return toInvalid([found]);
    }

    const refused = checkApplied(installed, found);

    invariant(refused.kind === 'refused', 'a check returns no result');

    return {
      kind: 'refused',
      refusal: refused.refusal,
      ...pickRefusalSentence(installed, refused.refusal),
      reads,
    };
  } catch (error) {
    return {
      kind: 'failed',
      reason: `the check of ${installed.name} failed: ${describeError(error)}`,
    };
  }
}

function toInvalid(found: readonly InvalidInput[]): Checked {
  return {
    kind: 'invalid',
    issues: found.map((entry) => ({ path: entry.path, message: entry.message })),
  };
}
