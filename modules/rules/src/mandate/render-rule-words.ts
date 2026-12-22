import { match } from 'ts-pattern';
import type { MatchFields, RuleCheck, RulingKind } from '../types.ts';
import { formatZonedISO } from './format-zoned-iso.ts';
import { renderCodeSpan } from './render-code-span.ts';

export interface WordedRule extends MatchFields {
  readonly ruling: RulingKind;
  readonly except?: readonly MatchFields[] | undefined;
  readonly expiresAtMs?: number | undefined;
  readonly condition?: string | undefined;
}

// A rule as one sentence, such as "**Allow** `notebook.write` when it can be undone.", built on the
// host so every client shows the same words. A time reads on the zone's wall clock.
export function renderRuleWords(rule: WordedRule, zone: string): string {
  const isAllow = rule.ruling === 'allow';

  const lead = match(rule.ruling)
    .with('allow', () => '**Allow**')
    .with('ask', () => '**Ask** before')
    .with('deny', () => '**Deny**')
    .exhaustive();

  const subject =
    rule.effects === undefined
      ? 'any action'
      : joinOr(rule.effects.map((effect) => renderCodeSpan(effect)));

  const phrases = collectPhrases({ ...rule, effects: undefined }, isAllow);
  const when = phrases.length === 0 ? '' : ` when ${joinAnd(phrases)}`;

  const until =
    rule.expiresAtMs === undefined ? '' : `, until ${formatZonedISO(rule.expiresAtMs, zone)}`;

  const condition = rule.condition === undefined ? '' : ', when its condition holds';

  // A block reads its lists the opposite way to its rule, so each block takes the other ruling's
  // words.
  const except =
    rule.except === undefined
      ? ''
      : `, except when ${joinOr(rule.except.map((block) => joinAnd(collectPhrases(block, !isAllow))))}`;

  return `${lead} ${subject}${when}${until}${condition}${except}.`;
}

function joinOr(items: readonly string[]): string {
  return joinList(items, 'or');
}

function joinList(items: readonly string[], word: string): string {
  const last = items.at(-1) ?? '';

  return items.length <= 1 ? last : `${items.slice(0, -1).join(', ')} ${word} ${last}`;
}

function collectPhrases(fields: MatchFields, isAllow: boolean): readonly string[] {
  const impact = fields.impact;

  return [
    ...(fields.effects === undefined ? [] : [renderEffects(fields.effects, isAllow)]),
    ...(impact?.changesData === undefined
      ? []
      : [impact.changesData ? 'it changes data' : 'it changes no data']),
    ...(impact?.undoable === undefined
      ? []
      : [impact.undoable ? 'it can be undone' : "it can't be undone"]),
    ...(impact?.widensAccess === undefined
      ? []
      : [impact.widensAccess ? 'it widens access' : 'it widens no access']),
    ...(impact?.destinations === undefined
      ? []
      : [renderDestinations(impact.destinations, isAllow)]),
    ...(impact?.price?.atMost === undefined ? [] : [`it costs at most $${impact.price.atMost}`]),
    ...(impact?.price?.over === undefined ? [] : [`it costs over $${impact.price.over}`]),
    ...(fields.cause === undefined
      ? []
      : [`its cause is a ${joinOr(fields.cause.map((type) => renderCodeSpan(type)))}`]),
    ...(fields.subjects === undefined
      ? []
      : [
          `its cause is ${joinOr(fields.subjects.map((subject) => renderCodeSpan(`${subject.type} ${subject.id}`)))}`,
        ]),
    ...(fields.uses === undefined ? [] : [renderUses(fields.uses, isAllow)]),
    ...(fields.actors === undefined
      ? []
      : [`the actor is ${joinOr(fields.actors.map((actor) => renderCodeSpan(actor)))}`]),
    ...(fields.checks ?? []).map((check) => renderCheck(check)),
  ];
}

function renderEffects(effects: readonly string[], isAllow: boolean): string {
  const listed = joinOr(effects.map((effect) => renderCodeSpan(effect)));

  return isAllow ? `every effect it has is ${listed}` : `it has the effect ${listed}`;
}

type Destinations = NonNullable<NonNullable<MatchFields['impact']>['destinations']>;

function renderDestinations(destinations: Destinations, isAllow: boolean): string {
  if (destinations === 'none') {
    return 'it reaches no place outside nixie';
  }

  const listed = joinOr(
    destinations.map((destination) =>
      destination.in === undefined
        ? `any ${destination.kind}`
        : `${destination.kind} ${joinOr(destination.in.map((place) => renderCodeSpan(place)))}`,
    ),
  );

  return isAllow ? `every place it reaches is ${listed}` : `a place it reaches is ${listed}`;
}

function renderUses(uses: NonNullable<MatchFields['uses']>, isAllow: boolean): string {
  const listed = joinOr(
    uses.map((used) =>
      used.in === undefined
        ? `any ${renderCodeSpan(used.type)}`
        : `${renderCodeSpan(used.type)} ${joinOr(used.in.map((id) => renderCodeSpan(id)))}`,
    ),
  );

  return isAllow ? `every thing it uses is ${listed}` : `it uses ${listed}`;
}

function renderCheck(check: RuleCheck): string {
  const arg = renderCodeSpan(check.arg);

  return match(check)
    .with({ op: 'eq' }, (eq) => `${arg} is ${renderCodeSpan(String(eq.value))}`)
    .with(
      { op: 'in' },
      (within) => `${arg} is ${joinOr(within.value.map((value) => renderCodeSpan(String(value))))}`,
    )
    .with({ op: 'matches' }, (pattern) => `${arg} matches ${renderCodeSpan(pattern.value)}`)
    .with({ op: 'lt' }, (below) => `${arg} is below ${below.value}`)
    .with({ op: 'gt' }, (above) => `${arg} is above ${above.value}`)
    .exhaustive();
}

function joinAnd(items: readonly string[]): string {
  return joinList(items, 'and');
}
