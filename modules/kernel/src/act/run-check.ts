import invariant from 'tiny-invariant';
import type { ReadTransaction, SubjectRef } from '../core-tier/types.ts';
import type { InstalledOperation } from '../kernel-parts.ts';
import { buildFeatureReadTx } from '../transactions/build-feature-read-tx.ts';
import { buildTxScope } from '../transactions/build-tx-scope.ts';
import type { InvalidInput, Issue } from '../types.ts';
import { checkApplied } from './apply-action.ts';
import { buildActionOrigin } from './build-action-origin.ts';
import { describeError } from './describe-error.ts';
import { pickRefusalSentence } from './pick-refusal-sentence.ts';
import type { ActDeps, ActionAsker } from './types.ts';

export type Checked =
  | { readonly kind: 'invalid'; readonly issues: readonly Issue[] }
  | {
      readonly kind: 'refused';
      readonly refusal: unknown;
      readonly sentence?: string;

      // what the check read, which a forget of any of them follows to the stored refusal
      readonly reads: readonly SubjectRef[];
    }
  | {
      readonly kind: 'failed';
      readonly reason: string;

      // what the check read, which the reason can quote
      readonly reads: readonly SubjectRef[];
    };

interface CheckRequest {
  readonly installed: InstalledOperation;
  readonly asker: ActionAsker;
  readonly sent: unknown;
  readonly value: unknown;
}

// Asks each service, then the operation, whether the action can work at all, from its input and the
// store as it stands. Null lets the action go on to the policy.
export async function runCheck(
  deps: ActDeps,
  tx: ReadTransaction,
  request: CheckRequest,
): Promise<Checked | null> {
  const installed = request.installed;
  const check = installed.operation.check;
  const inputChecks = deps.context.inputChecks;

  if (check === undefined && inputChecks.length === 0) {
    return null;
  }

  const action = buildActionOrigin(deps.context.operations, request.asker);
  const reads: SubjectRef[] = [];

  const ftx = buildFeatureReadTx(
    tx,
    buildTxScope(
      { env: deps.env, log: deps.context.log, ids: deps.context.ids },
      {
        feature: installed.feature,
        actorID: request.asker.actor.id,
        nowMs: deps.context.clock.now(),
        reads,
        writes: null,
      },
    ),
  );

  for (const inputCheck of inputChecks) {
    try {
      const issues = await inputCheck.check({
        schema: installed.operation.input,
        sent: request.sent,
        value: request.value,
        tx: { wired: ftx.wired, action },
      });

      if (issues.length > 0) {
        return toInvalid(issues);
      }
    } catch (error) {
      return {
        kind: 'failed',
        reason: `the ${inputCheck.service} service failed to check the input of ${installed.name}: ${describeError(error)}`,
        reads,
      };
    }
  }

  try {
    const found = await check?.(request.value, { ...ftx, action });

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

    invariant(refused.kind === 'refused', 'a check returns no done result');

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
      reads,
    };
  }
}

function toInvalid(found: readonly InvalidInput[]): Checked {
  return {
    kind: 'invalid',
    issues: found.map((entry) => ({ path: entry.path, message: entry.message })),
  };
}
