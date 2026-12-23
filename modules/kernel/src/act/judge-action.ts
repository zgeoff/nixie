import { isBroughtAllowed } from '../authoring/is-brought-allowed.ts';
import { isUseAllowed } from '../authoring/is-use-allowed.ts';
import type { UseLimit } from '../authoring/is-use-allowed.ts';
import type { ReadTransaction, SubjectRef } from '../core-tier/types.ts';
import type { InstalledOperation } from '../kernel-parts.ts';
import { parseImpactPlaces } from '../places/parse-impact-places.ts';
import type {
  Actor,
  Check,
  DescriptionField,
  Destination,
  JudgedImpact,
  Presence,
  Ruling,
  WiredRead,
} from '../types.ts';
import { findEffectIssue } from './find-effect-issue.ts';
import { markWaitStage } from './mark-wait-stage.ts';
import { pickEffects } from './pick-effects.ts';
import { readImpact } from './read-impact.ts';
import { POLICY_STOPPED, runPolicy } from './run-policy.ts';
import type { ActDeps, WaitMarks } from './types.ts';

export interface JudgeRequest {
  readonly installed: InstalledOperation;
  readonly actor: Actor;
  readonly cause: readonly SubjectRef[];
  readonly onlyUses: readonly UseLimit[];
  readonly presence: Presence | null;
  readonly value: unknown;
  readonly inputDigest: string;
  readonly check: Check;
  readonly signal: AbortSignal;

  // Judged in place of the destinations the impact names, for a place an attempt found.
  readonly destination?: Destination;

  // Null for a judgement in a read, which the store does not watch.
  readonly marks: WaitMarks | null;
}

// A policy that waited outside the database at the commit check is a fault, like one that is late.
const POLICY_WAITED =
  'the policy waited on something outside the database, so it could not rule at the commit check';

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
      readonly contactFields: readonly DescriptionField[];
    }
  | {
      readonly kind: 'failed';
      readonly reason: string;

      // what the impact read, which the reason can quote
      readonly reads: readonly SubjectRef[];
    }
  | typeof POLICY_STOPPED;

// Works out the action's impact from the store as it stands in this transaction, then asks the
// policy. The impact and the ruling are read again at commit, so a change in between counts.
export async function judgeAction(
  deps: ActDeps,
  tx: ReadTransaction,
  wired: WiredRead,
  request: JudgeRequest,
): Promise<Judgement> {
  const installed = request.installed;
  const atMs = deps.context.clock.now();
  const marks = request.marks;

  if (marks?.waited === 'impact') {
    return {
      kind: 'failed',
      reason: `the impact of ${installed.name} waited on something outside the database`,
      reads: [],
    };
  }

  markWaitStage(marks, 'impact');

  const read = await readImpact(deps, tx, {
    installed,
    origin: { actor: request.actor, cause: request.cause },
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
    contactFields: read.contactFields,
  } as const;

  // The work's own limits decide these, so no rule is asked.
  const broughtBy = installed.broughtBy;

  if (broughtBy !== null && !isBroughtAllowed(request.onlyUses, { ...installed, broughtBy })) {
    return { ...ruled, ruling: buildDenial(installed.name) };
  }

  const refused = (impact.uses ?? []).find((used) => !isUseAllowed(request.onlyUses, used));

  if (refused !== undefined) {
    return { ...ruled, ruling: buildDenial(`that ${refused.type}`) };
  }

  if (marks?.waited === 'policy') {
    return { ...ruled, ruling: buildFaultDenial(POLICY_WAITED), isFault: true };
  }

  if (request.destination !== undefined) {
    const found = parseImpactPlaces({ destinations: [request.destination] });

    if (found.kind === 'invalid') {
      return { ...ruled, ruling: { kind: 'deny', reason: { text: found.reason, credits: [] } } };
    }

    impact = { ...impact, destinations: found.destinations, contacts: found.contacts };
  }

  markWaitStage(marks, 'policy');

  const ruling = await runPolicy({
    policy: deps.context.policy,
    wired,
    input: {
      check: request.check,
      actor: request.actor,
      operation: installed.name,
      input: request.value,
      inputDigest: request.inputDigest,
      contentArgs: installed.operation.content ?? null,
      impact,
      effects,
      cause: request.cause,
      presence: request.presence,
      atMs,
      ...(answers === null ? {} : { answers }),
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
