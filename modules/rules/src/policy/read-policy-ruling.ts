import type { PolicyInput, ReadTx, Ruling, SubjectRef } from '@heynixie/kernel';
import type { RulesOptions } from '../create-rules.ts';
import { pickRuling } from '../match/pick-ruling.ts';
import { collectNamedUses } from '../propose/collect-named-uses.ts';
import type { RulesScope } from '../schema/rules-tables.ts';
import { readOperationArguments } from '../tables/read-operation-arguments.ts';
import type { ListedRule } from '../types.ts';
import { buildOfferedAsk } from './build-offered-ask.ts';
import { collectRulesSince } from './collect-rules-since.ts';
import { pickConsent } from './pick-consent.ts';
import { pickDelegatedRuling } from './pick-delegated-ruling.ts';
import { readCardOffers } from './read-card-offers.ts';
import { readCeilingID } from './read-ceiling-id.ts';
import { readConditionZone } from './read-condition-zone.ts';
import { readContacts } from './read-contacts.ts';
import { readNamesByShortID } from './read-names-by-short-id.ts';
import { readPlaces } from './read-places.ts';
import { readUses } from './read-uses.ts';
import { toConditionInput, toRuledAction } from './to-ruled-action.ts';

interface RulingTx extends Pick<ReadTx<RulesScope>, 'wired'> {
  readonly readShortID: (subject: SubjectRef) => Promise<string | null>;
}

// Reads the facts of the action once, then applies the rules to its actor and to each caller that
// delegated it, each under its own cause.
export async function readPolicyRuling(
  tx: RulingTx,
  input: PolicyInput,
  stored: readonly ListedRule[],
  options: RulesOptions,
): Promise<Ruling> {
  const consent = options.consent;
  const isRuled = input.actor.id !== consent.you;
  const chain = isRuled ? await readChain(tx, input, options) : [];

  if (chain === null) {
    const reason = { text: 'the caller could not be resolved', credits: [] };

    return { kind: 'deny', canRetry: true, reason };
  }

  // No rule judges what you do, so you limit nothing by having asked for the work.
  const callers = chain.filter((caller) => caller.actor.id !== consent.you);

  const ceilings = await readCeilings(tx, [input, ...callers], options);

  const placeLists = options.placeLists ?? {};
  const hasCondition = stored.some((rule) => rule.body?.condition !== undefined);

  const places = await readPlaces(tx.wired, input.impact.destinations, placeLists);
  const contacts = await readContacts(tx.wired, input.impact.contacts, placeLists);

  const subjects = input.impact.uses ?? [];

  const uses = await readUses(subjects, tx.readShortID);

  const zone = hasCondition ? await readConditionZone(options.readZone, tx.wired) : null;

  const named =
    isRuled && subjects.length > 0 ? await options.readNamedUses?.(tx.wired, subjects) : [];

  const names = await readNamesByShortID(named ?? [], tx.readShortID);

  const judge = (request: PolicyInput): Ruling => {
    const action = toRuledAction(request, zone, { places, contacts, uses });
    const condition = toConditionInput(action);
    const ceilingID = ceilings.get(action.actorID) ?? null;

    return pickConsent(consent, {
      names,
      input: request,
      ruleRuling: (latestAfterSeq) => {
        const rules = collectRulesSince(stored, action, latestAfterSeq);

        return pickRuling(rules, action, () => ({ condition }), ceilingID);
      },
      uses: collectNamedUses(uses, consent.leftOutOfOfferedRules),
      resolveArguments: () => readOperationArguments(tx.wired, input.operation),
    });
  };

  const ruling = pickDelegatedRuling(input, callers, judge);

  // Nobody sees a question from work with no action, and a delegated one only approves it once.
  if (ruling.kind !== 'ask' || input.check.kind === 'reach' || callers.length > 0) {
    return ruling;
  }

  const cardOffers = await readCardOffers(options.cardOffers, tx.wired, input);

  return buildOfferedAsk(ruling, cardOffers);
}

function readChain(
  tx: RulingTx,
  input: PolicyInput,
  options: RulesOptions,
): Promise<readonly Pick<PolicyInput, 'actor' | 'cause'>[] | null> {
  const readCallers = options.readCallers;

  return readCallers === undefined ? Promise.resolve([]) : readCallers(tx.wired, input);
}

// Whose ask and deny rules also bind each actor that is judged, by the actor's ID.
async function readCeilings(
  tx: RulingTx,
  judged: readonly Pick<PolicyInput, 'actor'>[],
  options: RulesOptions,
): Promise<ReadonlyMap<string, string | null>> {
  const ceilings = new Map<string, string | null>();

  for (const one of judged) {
    const actorID = one.actor.id;

    const ceilingID = await readCeilingID(options.readCeiling, tx.wired, actorID);

    ceilings.set(actorID, ceilingID);
  }

  return ceilings;
}
