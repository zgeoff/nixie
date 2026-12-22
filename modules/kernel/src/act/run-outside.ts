import type { SubjectRef } from '../core-tier/types.ts';
import type { InstalledOperation, OutsideApply } from '../kernel-parts.ts';
import type { ActionID, ActionResult, Actor, Presence } from '../types.ts';
import { checkApplied, pickForgottenReads, readHasErased } from './apply-action.ts';
import { buildTextDigest } from './build-text-digest.ts';
import { FORGOTTEN_REASON } from './constants.ts';
import type { CauseRun } from './create-cause-grants.ts';
import { describeError } from './describe-error.ts';
import { pickRefusalSentence } from './pick-refusal-sentence.ts';
import { pickStoredForm } from './pick-stored-form.ts';
import type { ActDeps } from './types.ts';
import { writeSettled, writeSettledAs } from './write-settled.ts';
import type { SettledResult } from './write-settled.ts';

export interface OutsideRequest {
  readonly actionID: ActionID;
  readonly installed: InstalledOperation;
  readonly outside: OutsideApply;
  readonly value: unknown;
  readonly actor: Actor;
  readonly cause: readonly SubjectRef[];
  readonly presence: Presence | null;
  readonly signal: AbortSignal;
  readonly run: CauseRun;
}

// Runs a kernel operation's work after its rulings committed, then settles the action in a
// transaction of its own. A forget of one of the result's sources before then keeps nothing.
export async function runOutside(deps: ActDeps, request: OutsideRequest): Promise<ActionResult> {
  const result = await readOutsideResult(request);

  const digest = (text: string) =>
    buildTextDigest(deps.env.fingerprint, request.installed.feature, text);

  const stored = pickStoredForm(request.installed, result, digest);

  return deps.context.write(async (ktx) => {
    const sources = result.kind === 'done' ? (result.sources ?? []) : [];
    const forgotten = pickForgottenReads(sources, request.run.erased);

    // An approved forget erases the approved action's older records, then writes its result.
    const isForgotten = await readHasErased(deps, ktx, forgotten);

    return isForgotten
      ? writeSettled(
          ktx,
          request.actionID,
          { kind: 'failed', actionID: request.actionID, reason: FORGOTTEN_REASON },
          [],
        )
      : writeSettledAs(ktx, { actionID: request.actionID, result, reads: [], stored });
  });
}

async function readOutsideResult(request: OutsideRequest): Promise<SettledResult> {
  const actionID = request.actionID;

  try {
    const returned = await request.outside(request.value, {
      id: actionID,
      actor: request.actor,
      cause: request.cause,
      presence: request.presence,
      signal: request.signal,
    });

    const applied = checkApplied(request.installed, returned.applied);

    if (applied.kind === 'refused') {
      return {
        kind: 'refused',
        actionID,
        refusal: applied.refusal,
        ...pickRefusalSentence(request.installed, applied.refusal),
      };
    }

    const sources = returned.sources.map((source) => ({ type: source.type, id: source.id }));

    return { kind: 'done', actionID, value: applied.value, sources };
  } catch (error) {
    return { kind: 'failed', actionID, reason: describeError(error) };
  }
}
