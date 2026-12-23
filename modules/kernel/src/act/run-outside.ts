import { OutsideWaitError } from '@heynixie/storage';
import type { UseLimit } from '../authoring/is-use-allowed.ts';
import type { SubjectRef } from '../core-tier/types.ts';
import type { InstalledOperation, KernelWriteTx, OutsideApply } from '../kernel-parts.ts';
import type { ActionID, ActionResult, Actor, Presence } from '../types.ts';
import { checkApplied } from './apply-action.ts';
import { buildTextDigest } from './build-text-digest.ts';
import { describeError } from './describe-error.ts';
import { POLICY_WAITED, judgeAction } from './judge-action.ts';
import { OutsideDeniedError } from './outside-denied-error.ts';
import { pickRefusalSentence } from './pick-refusal-sentence.ts';
import { pickStoredForm } from './pick-stored-form.ts';
import type { ActDeps, WaitMarks } from './types.ts';
import { writeSettledAs } from './write-settled.ts';
import type { SettledResult } from './write-settled.ts';

export interface OutsideRequest {
  readonly actionID: ActionID;
  readonly installed: InstalledOperation;
  readonly outside: OutsideApply;
  readonly value: unknown;
  readonly onlyUses: readonly UseLimit[];
  readonly inputDigest: string;
  readonly actor: Actor;
  readonly cause: readonly SubjectRef[];
  readonly presence: Presence | null;
  readonly signal: AbortSignal;
}

// Runs a kernel operation's work after its rulings committed, then settles the action in a
// transaction of its own.
export async function runOutside(deps: ActDeps, request: OutsideRequest): Promise<ActionResult> {
  const ran = await readOutsideResult(deps, request);

  const result = ran.result;

  const digest = (text: string) =>
    buildTextDigest(deps.env.fingerprint, request.installed.feature, text);

  const stored = pickStoredForm(request.installed, result, digest);

  return deps.context.write((ktx) =>
    writeSettledAs(ktx, {
      actionID: request.actionID,
      result,
      reads: [],
      stored,
      ...(ran.canRetry ? { freesKey: true } : {}),
    }),
  );
}

interface RanOutside {
  readonly result: SettledResult;
  readonly canRetry: boolean;
}

async function readOutsideResult(deps: ActDeps, request: OutsideRequest): Promise<RanOutside> {
  const actionID = request.actionID;
  const judging: { marks: WaitMarks | null } = { marks: null };

  try {
    const returned = await request.outside(request.value, {
      id: actionID,
      actor: request.actor,
      cause: request.cause,
      presence: request.presence,
      signal: request.signal,
      checkAgain: (ktx) => {
        const marks: WaitMarks = { current: null, waited: null, signal: ktx.tx.signal };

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

    return {
      result: { kind: 'done', actionID, value: applied.value, sources },
      canRetry: returned.canRetry === true,
    };
  } catch (error) {
    if (error instanceof OutsideDeniedError) {
      return { result: { kind: 'denied', actionID, reason: error.reason }, canRetry: false };
    }

    // The store dropped the write because the policy waited outside the database.
    if (error instanceof OutsideWaitError && judging.marks?.current === 'policy') {
      const reason = { text: POLICY_WAITED, credits: [] };

      return { result: { kind: 'denied', actionID, reason }, canRetry: false };
    }

    return {
      result: { kind: 'failed', actionID, reason: describeError(error) },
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
    actor: request.actor,
    cause: request.cause,
    onlyUses: request.onlyUses,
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
    throw new Error(judged.reason);
  }

  if (judged.ruling.kind !== 'allow') {
    throw new OutsideDeniedError(judged.ruling.reason);
  }
}
