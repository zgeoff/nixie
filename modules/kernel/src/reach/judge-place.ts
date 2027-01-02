import { match } from 'ts-pattern';
import { readStoppedCause } from '../act/read-stopped-cause.ts';
import { runPolicy } from '../act/run-policy.ts';
import type { ActDeps } from '../act/types.ts';
import { withActorLifetime } from '../actors/with-actor-lifetime.ts';
import { isUseAllowed } from '../authoring/is-use-allowed.ts';
import { systemActor } from '../authoring/system-actor.ts';
import type { KernelReadTx } from '../kernel-parts.ts';
import type { Reach } from '../network/types.ts';
import { toSiteHost } from '../places/to-site-host.ts';
import type { ContactPlace } from '../places/types.ts';
import type { ActionID, PolicyInput, Ruling, RulingReason } from '../types.ts';
import type { FeatureWork } from './create-refused-places.ts';
import { readIsCovered } from './read-is-covered.ts';

export interface NamedPlace {
  readonly scope?: Reach['scope'];
  readonly place: ContactPlace;
  readonly coveredBy: ActionID | null;
}

export interface JudgedPlace {
  readonly isAllowed: boolean;

  // A stopped job cannot report the current state of an account.
  readonly isStopped?: true;

  // Why the work stays away, or what let it go.
  readonly reason: string;

  // Null when the rules could not say, which nothing records.
  readonly ruling: Ruling['kind'] | null;

  // The items that decided the ruling.
  readonly credits: RulingReason['credits'];
}

// Asks the rules whether work with no action may go to one place, as a read by the feature itself.
// An ask is a refusal, because nobody would see a card, unless an action of the user covers it.
export async function judgePlace(
  deps: Pick<ActDeps, 'context' | 'env'>,
  ktx: KernelReadTx,
  by: FeatureWork,
  named: NamedPlace,
): Promise<JudgedPlace> {
  const input = buildInput(by, named, ktx.nowMs);
  const target = { ...named, ...by };
  const origin = by.origin;

  if (origin === undefined) {
    return judgeInput(deps, ktx, target, input);
  }

  const caller = {
    ...input,
    actor: origin.actor,
    cause: origin.cause,
    ...(origin.work === undefined ? {} : { work: origin.work }),
  };

  if (named.scope === undefined) {
    return judgeInput(deps, ktx, target, caller);
  }

  const stopped = await readStoppedCause(ktx, withActorLifetime(origin.actor.id, origin.cause));

  if (stopped !== null) {
    return {
      isAllowed: false,
      isStopped: true,
      reason: 'The caller cannot use this account.',
      ruling: 'deny',
      credits: [],
    };
  }

  const worker = await judgeInput(deps, ktx, target, input);

  if (!worker.isAllowed) {
    return worker;
  }

  if (named.scope.uses.some((used) => !isUseAllowed(origin.onlyUses, used))) {
    return {
      isAllowed: false,
      reason: 'The caller cannot use this account.',
      ruling: 'deny',
      credits: [],
    };
  }

  const result = await judgeInput(deps, ktx, target, caller);

  return result.isAllowed && worker.ruling === 'ask' ? worker : result;
}

function buildInput(by: FeatureWork, named: NamedPlace, atMs: number): PolicyInput {
  const place = named.place;

  return {
    check: { kind: 'reach', work: by.work },
    actor: systemActor(by.feature),
    operation: by.work,
    input: named.scope?.input ?? {},
    inputDigest: '',
    contentArgs: null,
    impact: {
      ...(named.scope === undefined ? {} : { uses: named.scope.uses }),
      changesData: false,
      undoable: true,
      destinations: [{ kind: 'host', id: toSiteHost(place.origin) }],
      contacts: [place],
      widensAccess: false,
    },
    effects: [by.work],
    cause: [],
    presence: null,
    atMs,
  };
}

async function judgeInput(
  deps: Pick<ActDeps, 'context' | 'env'>,
  ktx: KernelReadTx,
  named: NamedPlace & FeatureWork,
  input: PolicyInput,
): Promise<JudgedPlace> {
  const context = deps.context;

  const ruling = await runPolicy({
    policy: context.policy,
    wired: deps.env.wired.wireRead(ktx.tx),
    input,
    clock: context.clock,
    timeoutMs: context.policyTimeoutMs,
    signal: context.signal,
  });

  return match(ruling)
    .returnType<Promise<JudgedPlace> | JudgedPlace>()
    .with({ kind: 'allow' }, (allow) => ({
      isAllowed: true,
      reason: allow.reason.text,
      ruling: 'allow',
      credits: allow.reason.credits,
    }))
    .with({ kind: 'deny' }, (deny) => ({
      isAllowed: false,
      reason: deny.reason.text,
      ruling: 'deny',
      credits: deny.reason.credits,
    }))
    .with({ kind: 'ask' }, async (ask) => {
      const actionID = named.coveredBy;
      const coverage = { feature: named.feature, place: named.place, actionID };

      const isAllowed = await readIsCovered(ktx, context, coverage, named.origin);

      const reason = isAllowed
        ? 'an action that you did or approved covers it'
        : `${ask.reason.text}, and nobody sees a question from background work. Add a rule that allows ${input.operation}`;

      return { isAllowed, reason, ruling: 'ask', credits: ask.reason.credits };
    })
    .with({ kind: 'fault' }, (fault) => ({
      isAllowed: false,
      reason: fault.reason,
      ruling: null,
      credits: [],
    }))
    .with({ kind: 'stopped' }, () => ({
      isAllowed: false,
      reason: 'nixie is stopping',
      ruling: null,
      credits: [],
    }))
    .exhaustive();
}
