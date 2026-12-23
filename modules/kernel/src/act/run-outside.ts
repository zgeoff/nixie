import type { SubjectRef } from '../core-tier/types.ts';
import type { InstalledOperation, OutsideApply } from '../kernel-parts.ts';
import type { ActionID, ActionResult, Actor, Presence } from '../types.ts';
import { checkApplied } from './apply-action.ts';
import { buildTextDigest } from './build-text-digest.ts';
import { describeError } from './describe-error.ts';
import { pickRefusalSentence } from './pick-refusal-sentence.ts';
import { pickStoredForm } from './pick-stored-form.ts';
import type { ActDeps } from './types.ts';
import { writeSettledAs } from './write-settled.ts';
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
}

// Runs a kernel operation's work after its rulings committed, then settles the action in a
// transaction of its own.
export async function runOutside(deps: ActDeps, request: OutsideRequest): Promise<ActionResult> {
  const ran = await readOutsideResult(request);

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

async function readOutsideResult(request: OutsideRequest): Promise<RanOutside> {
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
    return {
      result: { kind: 'failed', actionID, reason: describeError(error) },
      canRetry: false,
    };
  }
}
