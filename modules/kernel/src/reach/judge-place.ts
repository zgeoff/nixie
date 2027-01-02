import { match } from 'ts-pattern';
import { runPolicy } from '../act/run-policy.ts';
import type { ActDeps } from '../act/types.ts';
import { systemActor } from '../authoring/system-actor.ts';
import type { KernelReadTx } from '../kernel-parts.ts';
import { toSiteHost } from '../places/to-site-host.ts';
import type { ContactPlace } from '../places/types.ts';
import type { ActionID, PolicyInput, Ruling, RulingReason } from '../types.ts';
import type { FeatureWork } from './create-refused-places.ts';
import { readIsCovered } from './read-is-covered.ts';

export interface NamedPlace {
  readonly place: ContactPlace;
  readonly coveredBy: ActionID | null;
}

export interface JudgedPlace {
  readonly isAllowed: boolean;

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
  const context = deps.context;

  const ruling = await runPolicy({
    policy: context.policy,
    wired: deps.env.wired.wireRead(ktx.tx),
    input: buildInput(by, named.place, ktx.nowMs),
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
      const coverage = { feature: by.feature, place: named.place, actionID };

      const isAllowed = await readIsCovered(ktx, context, coverage, by.origin);

      const reason = isAllowed
        ? 'an action that you did or approved covers it'
        : `${ask.reason.text}, and nobody sees a question from background work. Add a rule that allows ${by.work}`;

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

function buildInput(by: FeatureWork, place: ContactPlace, atMs: number): PolicyInput {
  return {
    check: { kind: 'reach', work: by.work },
    actor: by.origin?.actor ?? systemActor(by.feature),
    ...(by.origin?.work === undefined ? {} : { work: by.origin.work }),
    operation: by.work,
    input: {},
    inputDigest: '',
    contentArgs: null,
    impact: {
      changesData: false,
      undoable: true,
      destinations: [{ kind: 'host', id: toSiteHost(place.origin) }],
      contacts: [place],
      widensAccess: false,
    },
    effects: [by.work],
    cause: by.origin?.cause ?? [],
    presence: null,
    atMs,
  };
}
