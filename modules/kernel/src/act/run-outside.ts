import { OutsideWaitError } from '@heynixie/storage';
import type { SubjectRef } from '../core-tier/types.ts';
import type { InstalledOperation, KernelWriteTx, OutsideApply } from '../kernel-parts.ts';
import type { ActionID, ActionResult, Presence } from '../types.ts';
import { checkApplied } from './apply-action.ts';
import { FORGOTTEN_REASON } from './constants.ts';
import { describeError } from './describe-error.ts';
import { POLICY_WAITED, judgeAction } from './judge-action.ts';
import { OutsideDeniedError } from './outside-denied-error.ts';
import { OutsideFailedError } from './outside-failed-error.ts';
import { pickRefusalSentence } from './pick-refusal-sentence.ts';
import { pickStoredForm } from './pick-stored-form.ts';
import { readIsActionForgotten } from './read-is-action-forgotten.ts';
import type { ActDeps, ActionAsker, WaitMarks } from './types.ts';
import { writeSettledAs } from './write-settled.ts';
import type { SettledResult } from './write-settled.ts';

export interface OutsideRequest {
  readonly actionID: ActionID;
  readonly installed: InstalledOperation;
  readonly outside: OutsideApply;
  readonly value: unknown;
  readonly asker: ActionAsker;
  readonly inputDigest: string;
  readonly presence: Presence | null;
  readonly signal: AbortSignal;
}

// Runs a kernel operation's work after its rulings committed, then settles the action in a
// transaction of its own.
export async function runOutside(deps: ActDeps, request: OutsideRequest): Promise<ActionResult> {
  const ran = await readOutsideResult(deps, request);

  const result = ran.result;

  const stored =
    ran.storedValue === undefined
      ? pickStoredForm(request.installed, result)
      : { kind: 'value' as const, value: ran.storedValue.value };

  return deps.context.write(async (ktx) => {
    const isForgotten = await readIsActionForgotten(deps.context.log, ktx, request.actionID);

    if (isForgotten) {
      return { kind: 'failed', actionID: request.actionID, reason: FORGOTTEN_REASON };
    }

    return writeSettledAs(ktx, {
      actionID: request.actionID,
      result,
      reads: ran.reads ?? [],
      stored,
      ...(ran.canRetry ? { freesKey: true } : {}),
    });
  });
}

interface RanOutside {
  readonly result: SettledResult;

  // What the impact read when it was checked again and failed, which Activity shows.
  readonly reads?: readonly SubjectRef[];
  readonly canRetry: boolean;
  readonly storedValue?: { readonly value: unknown };
}

async function readOutsideResult(deps: ActDeps, request: OutsideRequest): Promise<RanOutside> {
  const actionID = request.actionID;
  const judging: { marks: WaitMarks | null } = { marks: null };

  try {
    const returned = await request.outside(request.value, {
      id: actionID,
      actor: request.asker.actor,
      ...(request.asker.work === undefined ? {} : { work: request.asker.work }),
      cause: request.asker.cause,
      presence: request.presence,
      signal: request.signal,
      checkAgain: (ktx) => {
        const marks: WaitMarks = { current: null, waited: new Set(), signal: ktx.tx.signal };

        judging.marks = marks;

        return checkAgain(deps, ktx, request, marks);
      },
    });

    const applied = checkApplied(request.installed, returned.applied);

    if (applied.kind === 'refused') {
      return {
        result: {
          kind: 'refused',
          actionID,
          refusal: applied.refusal,
          ...pickRefusalSentence(request.installed, applied.refusal),
        },
        canRetry: false,
      };
    }

    const sources = returned.sources.map((source) => ({ type: source.type, id: source.id }));
    const canRetry = returned.canRetry === true;

    return {
      result: { kind: 'done', actionID, value: applied.value, sources },
      canRetry,
      ...(returned.storedValue === undefined ? {} : { storedValue: returned.storedValue }),
    };
  } catch (error) {
    if (error instanceof OutsideDeniedError) {
      const ruling = error.ruling;
      const canRetry = ruling.kind === 'deny' && ruling.canRetry === true;

      return {
        result: {
          kind: 'denied',
          actionID,
          reason: ruling.reason,
          ...(canRetry ? { canRetry } : {}),
        },
        canRetry,
      };
    }

    // The store dropped the write because the policy waited outside the database.
    if (error instanceof OutsideWaitError && judging.marks?.current === 'policy') {
      const reason = { text: POLICY_WAITED, credits: [] };

      return { result: { kind: 'denied', actionID, reason }, canRetry: false };
    }

    return {
      result: { kind: 'failed', actionID, reason: describeError(error) },
      ...(error instanceof OutsideFailedError ? { reads: error.reads } : {}),
      canRetry: false,
    };
  }
}

async function checkAgain(
  deps: ActDeps,
  ktx: KernelWriteTx,
  request: OutsideRequest,
  marks: WaitMarks,
): Promise<void> {
  const judged = await judgeAction(deps, ktx, ktx.wired, {
    installed: request.installed,
    asker: request.asker,
    presence: request.presence,
    value: request.value,
    inputDigest: request.inputDigest,
    check: { kind: 'new' },
    signal: request.signal,
    marks,
  });

  if (judged.kind === 'stopped') {
    throw new Error('nixie stopped before the work was done');
  }

  if (judged.kind === 'failed') {
    throw new OutsideFailedError(judged.reason, judged.reads);
  }

  if (judged.ruling.kind !== 'allow') {
    throw new OutsideDeniedError(judged.ruling);
  }
}
