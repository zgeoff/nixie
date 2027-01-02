import { isBroughtAllowed } from '../authoring/is-brought-allowed.ts';
import { isUseAllowed } from '../authoring/is-use-allowed.ts';
import type { SubjectRef } from '../core-tier/types.ts';
import type { InstalledOperation, KernelReadTx, KernelWriteTx } from '../kernel-parts.ts';
import type { FoundPlace } from '../places/parse-found-place.ts';
import type { Check, JudgedImpact, Presence, Ruling, WiredRead } from '../types.ts';
import { buildPolicyFacts } from './build-policy-facts.ts';
import { canReachOperation } from './can-reach-operation.ts';
import { findEffectIssue } from './find-effect-issue.ts';
import { markWaitStage } from './mark-wait-stage.ts';
import { pickEffects } from './pick-effects.ts';
import { readImpact } from './read-impact.ts';
import { POLICY_STOPPED, runPolicy } from './run-policy.ts';
import type { ActDeps, ActionAsker, CardContacts, WaitMarks } from './types.ts';

export interface JudgeRequest {
  readonly intent?: unknown;
  readonly installed: InstalledOperation;
  readonly asker: ActionAsker;
  readonly presence: Presence | null;
  readonly value: unknown;
  readonly inputDigest: string;
  readonly check: Check;
  readonly signal: AbortSignal;

  // Judged in place of the places the impact names, for one that an attempt found or a probe goes to.
  readonly found?: FoundPlace;

  // Null for a judgement in a read, which the store does not watch.
  readonly marks: WaitMarks | null;
}

// A policy that waited outside the database at the commit check is a fault, like one that is late.
export const POLICY_WAITED =
  'the rules waited on something outside the database, so they could not decide at the commit check';

export type Judgement =
  | {
      readonly kind: 'ruled';
      readonly ruling: Ruling;

      // The policy broke and nobody ruled, so the ruling is a deny that stands in for one.
      readonly isFault: boolean;
      readonly atMs: number;
      readonly impact: JudgedImpact;

      // Nothing says where a send of the action would go.
      readonly namesNoPlace: boolean;

      // What the card says of where the requests go.
      readonly cardContacts: CardContacts;
    }
  | {
      readonly kind: 'failed';
      readonly reason: string;

      // what the impact read, which Activity shows when a recorded action fails by it
      readonly reads: readonly SubjectRef[];

      // The impact names a place that no request can go to, which no wait mends.
      readonly hasBadPlace?: true;
    }
  | typeof POLICY_STOPPED;

// Works out the action's impact from the store as it stands in this transaction, then asks the
// policy. The impact and the ruling are read again at commit, so a change in between counts.
export async function judgeAction(
  deps: ActDeps,
  ktx: KernelReadTx | KernelWriteTx,
  wired: WiredRead,
  request: JudgeRequest,
): Promise<Judgement> {
  const installed = request.installed;
  const asker = request.asker;
  const atMs = ktx.nowMs;
  const marks = request.marks;

  if (marks?.waited.has('impact') === true) {
    return {
      kind: 'failed',
      reason: `the impact of ${installed.name} waited on something outside the database`,
      reads: [],
    };
  }

  markWaitStage(marks, 'impact');

  const read = await readImpact(deps, ktx, {
    installed,
    asker,
    intent: request.check.kind === 'attempt' ? request.intent : undefined,
    value: request.value,
  });

  markWaitStage(marks, null);

  if (read.kind === 'failed') {
    return read;
  }

  const answers = read.answers;
  const borrowsImpact = installed.kernelImpact !== null;
  let impact = read.impact;

  // A borrowed impact says what the other action does, not what this one does.
  const effects = borrowsImpact ? installed.effects : pickEffects(installed, impact);
  const effectIssue = findEffectIssue(installed, effects, deps.context.operations);

  if (effectIssue !== null) {
    return { kind: 'failed', reason: effectIssue, reads: read.reads };
  }

  const ruled = {
    kind: 'ruled',
    isFault: false,
    atMs,
    impact,
    namesNoPlace: read.namesNoPlace,
    cardContacts: read.cardContacts,
  } as const;

  // The work's own limits decide these, so no rule is asked.
  const broughtBy = installed.broughtBy;

  if (asker.work !== undefined && !canReachOperation(deps.context, asker.work.caller, installed)) {
    return { ...ruled, ruling: buildDenial(installed.name) };
  }

  if (broughtBy !== null && !isBroughtAllowed(asker.onlyUses, { ...installed, broughtBy })) {
    return { ...ruled, ruling: buildDenial(installed.name) };
  }

  const refused = (impact.uses ?? []).find((used) => !isUseAllowed(asker.onlyUses, used));

  if (refused !== undefined) {
    return { ...ruled, ruling: buildDenial(`that ${refused.type}`) };
  }

  if (marks?.waited.has('policy') === true) {
    return { ...ruled, ruling: buildFaultDenial(POLICY_WAITED), isFault: true };
  }

  if (request.found !== undefined) {
    const found = request.found;

    impact = { ...impact, destinations: [found.destination], contacts: found.contacts };
  }

  markWaitStage(marks, 'policy');

  const ruling = await runPolicy({
    policy: deps.context.policy,
    wired,
    input: {
      ...buildPolicyFacts({
        installed,
        asker,
        value: request.value,
        inputDigest: request.inputDigest,
        impact,
        answers,
        atMs,
      }),
      check: request.check,
      presence: request.presence,
    },
    clock: deps.context.clock,
    timeoutMs: deps.context.policyTimeoutMs,
    signal: request.signal,
  });

  markWaitStage(marks, null);

  if (ruling.kind === 'stopped') {
    return POLICY_STOPPED;
  }

  if (ruling.kind === 'fault') {
    return { ...ruled, ruling: buildFaultDenial(ruling.reason), isFault: true, impact };
  }

  return { ...ruled, ruling, impact };
}

function buildDenial(what: string): Ruling {
  return { kind: 'deny', reason: { text: `this work was not given ${what}`, credits: [] } };
}

function buildFaultDenial(text: string): Ruling {
  return { kind: 'deny', reason: { text, credits: [] } };
}
