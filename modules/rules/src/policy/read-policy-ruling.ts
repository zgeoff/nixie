import { isDeepStrictEqual } from 'node:util';
import type { PolicyInput, ReadTx, Ruling, SubjectRef } from '@heynixie/kernel';
import { readCallers } from '../callers/read-callers.ts';
import type { RulesOptions } from '../create-rules.ts';
import { joinPlaceEntries } from '../grant/join-place-entries.ts';
import { toPlaceEntry } from '../grant/to-place-entry.ts';
import { isPlacesMatch } from '../match/is-places-match.ts';
import { matchRule } from '../match/match-rule.ts';
import { pickRuling } from '../match/pick-ruling.ts';
import { collectNamedUses } from '../propose/collect-named-uses.ts';
import type { RulesScope } from '../schema/rules-tables.ts';
import { readOperationArguments } from '../tables/read-operation-arguments.ts';
import type { ListedRule, RuleBody } from '../types.ts';
import { buildOfferedAsk } from './build-offered-ask.ts';
import { collectRulesSince } from './collect-rules-since.ts';
import { pickConsent } from './pick-consent.ts';
import { readCardOffers } from './read-card-offers.ts';
import { readCeilingID } from './read-ceiling-id.ts';
import { readConditionZone } from './read-condition-zone.ts';
import { readContacts } from './read-contacts.ts';
import { readNamesByShortID } from './read-names-by-short-id.ts';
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

  const ceilingID = await readCeilingID(options.readCeiling, tx.wired, input.actor.id);

  const placeLists = options.placeLists ?? {};
  const hasCondition = stored.some((rule) => rule.body?.condition !== undefined);

  const places = await readPlaces(tx.wired, input.impact.destinations, placeLists);
  const contacts = await readContacts(tx.wired, input.impact.contacts, placeLists);

  const scope =
    isRuled && !isPlacesMatch('none', { destinations: places, contacts }, true)
      ? await options.readPlaceScope?.(tx.wired, input.actor.id)
      : null;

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

  const scopeEntries =
    scope === null || scope === undefined
      ? null
      : joinPlaceEntries(scope.map((line) => toPlaceEntry(line)));

  const outsidePlaces =
    scopeEntries !== null &&
    !isPlacesMatch(scopeEntries, action.impact, true, { includePaymentFrames: true });

  const ruling = pickConsent(consent, {
    names,
    callers,
    input,
    outsidePlaces,
    ruleRuling: (latestAfterSeq) => {
      const rules = collectRulesSince(stored, action, latestAfterSeq);

      const applicable = outsidePlaces
        ? rules.filter((rule) => {
            const body = rule.body;

            return body?.ruling !== 'allow' || isPlaceAllow(body, action.effects, starterRules);
          })
        : rules;

      return pickRuling(applicable, action, () => ({ condition }), ceilingID);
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

function isPlaceAllow(
  rule: RuleBody,
  effects: readonly string[],
  starterRules: readonly RuleBody[],
): boolean {
  const coversReach =
    Array.isArray(rule.impact?.destinations) ||
    effects.every((effect) => rule.effects?.includes(effect) === true);

  if (!coversReach) {
    return false;
  }

  const terms = toRuleTerms(rule);

  return !starterRules.some((starter) => isDeepStrictEqual(terms, toRuleTerms(starter)));
}

function toRuleTerms(rule: RuleBody): Omit<RuleBody, 'name' | 'note'> {
  const { name: _name, note: _note, ...terms } = rule;

  return terms;
}
