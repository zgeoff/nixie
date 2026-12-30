import type { PolicyInput, ReadTx, Ruling, SubjectRef } from '@heynixie/kernel';
import { readCallers } from '../callers/read-callers.ts';
import type { RulesOptions } from '../create-rules.ts';
import { matchRule } from '../match/match-rule.ts';
import { pickRuling } from '../match/pick-ruling.ts';
import { collectNamedUses } from '../propose/collect-named-uses.ts';
import type { RulesScope } from '../schema/rules-tables.ts';
import { readOperationArguments } from '../tables/read-operation-arguments.ts';
import type { ListedRule, RuleBody } from '../types.ts';
import { buildOfferedAsk } from './build-offered-ask.ts';
import { collectRulesSince } from './collect-rules-since.ts';
import { collectScopedRules } from './collect-scoped-rules.ts';
import { isPlaceAllow } from './is-place-allow.ts';
import { pickConsent } from './pick-consent.ts';
import { readCardOffers } from './read-card-offers.ts';
import { readConditionZone } from './read-condition-zone.ts';
import { readContacts } from './read-contacts.ts';
import { readNamesByShortID } from './read-names-by-short-id.ts';
import { readOutsidePlaces } from './read-outside-places.ts';
import { readPlaces } from './read-places.ts';
import { readUses } from './read-uses.ts';
import { toConditionInput, toRuledAction } from './to-ruled-action.ts';

// The options of the feature, with each starter rule as it is saved.
type RulingOptions = Omit<RulesOptions, 'starterRules'> & {
  readonly starterRules: readonly RuleBody[];
};

interface RulingTx extends Pick<ReadTx<RulesScope>, 'wired'> {
  readonly readShortID: (subject: SubjectRef) => Promise<string | null>;
}

export async function readPolicyRuling(
  tx: RulingTx,
  input: PolicyInput,
  stored: readonly ListedRule[],
  options: RulingOptions,
): Promise<Ruling> {
  const starterRules = options.starterRules;
  const consent = options.consent;
  const isRuled = input.actor.id !== consent.you;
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

  // the asking actor alone, which is all an offered rule names
  const callers = await readCallers(tx, options.callers, input.actor.id);

  const action = toRuledAction(input, zone, { places, contacts, uses });
  const condition = toConditionInput(action);

  const outsidePlaces = await readOutsidePlaces(options, tx.wired, action);

  const ruling = pickConsent(consent, {
    names,
    callers,
    input,
    outsidePlaces,
    ruleRuling: (latestAfterSeq) => {
      const rules = collectRulesSince(stored, action, latestAfterSeq);

      const applicable = outsidePlaces
        ? collectScopedRules(rules, action.effects, starterRules)
        : rules;

      return pickRuling(applicable, action, () => ({ condition }));
    },
    isOfferApplicable: (body) =>
      !outsidePlaces ||
      (isPlaceAllow(body, action.effects, starterRules) &&
        matchRule(body, action, { condition }) === 'match'),
    uses: collectNamedUses(uses, consent.leftOutOfOfferedRules),
    resolveArguments: () => readOperationArguments(tx.wired, input.operation),
  });

  // Nobody sees a question from work with no action.
  if (ruling.kind !== 'ask' || input.check.kind === 'reach') {
    return ruling;
  }

  const cardOffers = await readCardOffers(options.cardOffers, tx.wired, input);

  return buildOfferedAsk(ruling, cardOffers);
}
