import { match } from 'ts-pattern';
import { FEATURE_ACTOR_PREFIX } from '../callers/constants.ts';
import type { Callers, MatchFields, RuleCheck, RulingKind, UseNames } from '../types.ts';
import { formatCardTime } from './format-card-time.ts';
import { formatZonedISO } from './format-zoned-iso.ts';
import { renderAddress } from './render-address.ts';
import { renderCodeSpan } from './render-code-span.ts';
import { renderPlainValue } from './render-plain-value.ts';

export interface WordedRule extends MatchFields {
  readonly ruling: RulingKind;
  readonly except?: readonly MatchFields[] | undefined;
  readonly expiresAtMs?: number | undefined;
  readonly condition?: string | undefined;
}

// marked: with Markdown around the ruling and each value, as a model reads it. plain: with no marks, as
// a card shows it.
type RuleWording = 'marked' | 'plain';

type RenderValue = (text: string) => string;

const VALUES: Readonly<Record<RuleWording, RenderValue>> = {
  marked: renderCodeSpan,
  plain: renderPlainValue,
};

const ENDS: Readonly<Record<RuleWording, (atMs: number, zone: string) => string>> = {
  marked: formatZonedISO,
  plain: formatCardTime,
};

export interface RenderOptions {
  // the zone whose wall clock a time reads on
  readonly zone: string;
  readonly wording: RuleWording;
  readonly names: UseNames;
  readonly callers: Callers;
}

// A rule as one sentence, such as "**Allow** `notebook.write` when it can be undone.", built on the
// host so every client shows the same words. An ID reads as its name or as unknown, never as a name,
// and a caller's name is found by the actor ID that the saved rule holds.
export function renderRuleWords(rule: WordedRule, options: RenderOptions): string {
  const zone = options.zone;
  const wording = options.wording;
  const isAllow = rule.ruling === 'allow';
  const renderValue = VALUES[wording];

  const renderUsed = (type: string, id: string): string => {
    const ofType = options.names.get(type);

    if (ofType === undefined) {
      return renderValue(id);
    }

    const name = ofType.get(id);

    return name === undefined ? `the unknown ID ${renderValue(id)}` : renderValue(name);
  };

  const mark = wording === 'marked' ? '**' : '';

  const lead = match(rule.ruling)
    .with('allow', () => `${mark}Allow${mark}`)
    .with('ask', () => `${mark}Ask${mark} before`)
    .with('deny', () => `${mark}Deny${mark}`)
    .exhaustive();

  const subject =
    rule.effects === undefined
      ? 'any action'
      : joinOr(rule.effects.map((effect) => renderValue(effect)));

  const renderers = {
    renderValue,
    renderUsed,
    renderCallers: (actorIDs: readonly string[]) =>
      renderCallers(actorIDs, options.callers, renderValue),
  };

  const phrases = collectPhrases({ ...rule, effects: undefined }, isAllow, renderers);
  const when = phrases.length === 0 ? '' : ` when ${joinAnd(phrases)}`;
  const formatEnd = ENDS[wording];

  const until =
    rule.expiresAtMs === undefined ? '' : `, until ${formatEnd(rule.expiresAtMs, zone)}`;

  const condition = rule.condition === undefined ? '' : ', when its condition holds';

  // A block reads its lists the opposite way to its rule, so each block takes the other ruling's
  // words.
  const except =
    rule.except === undefined
      ? ''
      : `, except when ${joinOr(rule.except.map((block) => joinAnd(collectPhrases(block, !isAllow, renderers))))}`;

  const reach = isAllow && isOpenCommand(rule) ? renderReach(rule) : '';

  return `${lead} ${subject}${when}${until}${condition}${except}.${reach}`;
}

function joinOr(items: readonly string[]): string {
  return joinList(items, 'or');
}

function joinList(items: readonly string[], word: string): string {
  const last = items.at(-1) ?? '';

  return items.length <= 1 ? last : `${items.slice(0, -1).join(', ')} ${word} ${last}`;
}

// Agents, and any actor that nothing knows, read as "the agent is". With any other caller, each is
// named as where the action comes from.
function renderCallers(
  actorIDs: readonly string[],
  callers: Callers,
  renderValue: RenderValue,
): string {
  const agents: { words: string; isKnown: boolean }[] = [];
  const others: string[] = [];

  for (const actorID of actorIDs) {
    const agent = callers.agents.find((one) => one.actorID === actorID);
    const caller = callers.system.find((one) => one.actorID === actorID);

    if (agent !== undefined) {
      const retired = agent.state === 'retired' ? ' (retired)' : '';

      agents.push({ words: `${renderValue(agent.name)}${retired}`, isKnown: true });
    } else if (caller !== undefined) {
      others.push(caller.words);
    } else if (callers.workerIDs?.has(actorID) === true) {
      const feature = actorID.slice(FEATURE_ACTOR_PREFIX.length);

      others.push(`nixie's own ${renderValue(feature)} work`);
    } else {
      agents.push({ words: `the unknown ID ${renderValue(actorID)}`, isKnown: false });
    }
  }

  if (others.length === 0) {
    return `the agent is ${joinOr(agents.map((agent) => agent.words))}`;
  }

  // One clause, so no other condition of the rule reads as part of one side of the "or".
  const named = agents.map((agent) => (agent.isKnown ? `the agent ${agent.words}` : agent.words));

  return `it comes from ${joinOr([...named, ...others])}`;
}

interface Renderers {
  readonly renderValue: RenderValue;

  // for a thing that the action uses
  readonly renderUsed: (type: string, id: string) => string;
  readonly renderCallers: (actorIDs: readonly string[]) => string;
}

function collectPhrases(
  fields: MatchFields,
  isAllow: boolean,
  renderers: Renderers,
): readonly string[] {
  const impact = fields.impact;
  const renderValue = renderers.renderValue;

  return [
    ...(fields.effects === undefined ? [] : [renderEffects(fields.effects, isAllow, renderValue)]),
    ...(impact?.changesData === undefined
      ? []
      : [impact.changesData ? 'it changes data' : 'it changes no data']),
    ...(impact?.undoable === undefined
      ? []
      : [impact.undoable ? 'it can be undone' : "it can't be undone"]),
    ...(impact?.widensAccess === undefined
      ? []
      : [impact.widensAccess ? 'it lets nixie do more' : "it doesn't let nixie do more"]),
    ...(impact?.destinations === undefined
      ? []
      : [renderDestinations(impact.destinations, isAllow, renderValue)]),
    ...(impact?.price?.atMost === undefined ? [] : [renderMost(impact.price.atMost)]),
    ...(impact?.price?.over === undefined ? [] : [`it costs over $${impact.price.over}`]),
    ...(fields.cause === undefined
      ? []
      : [`its cause is a ${joinOr(fields.cause.map((type) => renderValue(type)))}`]),
    ...(fields.subjects === undefined
      ? []
      : [
          `its cause is ${joinOr(fields.subjects.map((subject) => renderValue(`${subject.type} ${subject.id}`)))}`,
        ]),
    ...(fields.uses === undefined ? [] : [renderUses(fields.uses, isAllow, renderers)]),
    ...(fields.actors === undefined ? [] : [renderers.renderCallers(fields.actors)]),
    ...renderChecks(fields.checks ?? [], renderValue),
  ];
}

function renderEffects(
  effects: readonly string[],
  isAllow: boolean,
  renderValue: RenderValue,
): string {
  const listed = joinOr(effects.map((effect) => renderValue(effect)));

  return isAllow ? `every effect it has is ${listed}` : `it has the effect ${listed}`;
}

type Destinations = NonNullable<NonNullable<MatchFields['impact']>['destinations']>;

function renderDestinations(
  destinations: Destinations,
  isAllow: boolean,
  renderValue: RenderValue,
): string {
  if (destinations === 'none') {
    return 'it reaches no place outside nixie';
  }

  const listed = joinOr(
    destinations.map((destination) =>
      destination.in === undefined
        ? `any ${destination.kind}${renderRange(destination.within, renderValue)}`
        : `${destination.kind} ${joinOr(destination.in.map((place) => renderPlace(destination.kind, place, renderValue)))}${renderRange(destination.within, renderValue)}`,
    ),
  );

  return isAllow ? `every place it reaches is ${listed}` : `a place it reaches is ${listed}`;
}

function renderRange(within: string | undefined, renderValue: RenderValue): string {
  return within === undefined ? '' : ` at an address in ${renderValue(within)}`;
}

function renderPlace(kind: string, place: string, renderValue: RenderValue): string {
  return kind === 'address' ? renderAddress(place, renderValue) : renderValue(place);
}

function renderMost(price: number): string {
  return price === 0 ? 'it costs nothing' : `it costs at most $${price}`;
}

function renderUses(
  uses: NonNullable<MatchFields['uses']>,
  isAllow: boolean,
  renderers: Renderers,
): string {
  const renderValue = renderers.renderValue;
  const renderUsed = renderers.renderUsed;

  if (!isAllow) {
    const listed = uses.map((used) =>
      used.in === undefined
        ? `any ${renderValue(used.type)}`
        : `${renderValue(used.type)} ${joinOr(used.in.map((id) => renderUsed(used.type, id)))}`,
    );

    return `it uses ${joinOr(listed)}`;
  }

  // An allow holds the things of each type it names to those it lists, and says nothing of others.
  const held = [...Map.groupBy(uses, (used) => used.type)].map(([type, entries]) => {
    const ids = entries.flatMap((entry) => entry.in ?? []);

    return entries.some((entry) => entry.in === undefined)
      ? `it uses any ${renderValue(type)}`
      : `every ${renderValue(type)} it uses is ${joinOr(ids.map((id) => renderUsed(type, id)))}`;
  });

  return joinAnd(held);
}

function joinAnd(items: readonly string[]): string {
  return joinList(items, 'and');
}

function renderChecks(checks: readonly RuleCheck[], renderValue: RenderValue): readonly string[] {
  const leftOut = checks.filter((check) => check.op === 'left-out');
  const verb = leftOut.length === 1 ? 'is' : 'are';

  return [
    ...checks.flatMap((check) =>
      check.op === 'left-out' ? [] : [renderCheck(check, renderValue)],
    ),
    ...(leftOut.length === 0
      ? []
      : [`${joinAnd(leftOut.map((check) => renderValue(check.arg)))} ${verb} left out`]),
  ];
}

type ValueCheck = Exclude<RuleCheck, { readonly op: 'left-out' }>;

function renderCheck(check: ValueCheck, renderValue: RenderValue): string {
  const arg = renderValue(check.arg);

  return match(check)
    .with({ op: 'eq' }, (eq) => `${arg} is ${renderValue(String(eq.value))}`)
    .with(
      { op: 'in' },
      (within) => `${arg} is ${joinOr(within.value.map((value) => renderValue(String(value))))}`,
    )
    .with({ op: 'matches' }, (pattern) => `${arg} matches ${renderValue(pattern.value)}`)
    .with({ op: 'first-words' }, (first) => `${arg} starts with ${renderValue(first.value)}`)
    .with({ op: 'lt' }, (below) => `${arg} is below ${below.value}`)
    .with({ op: 'gt' }, (above) => `${arg} is above ${above.value}`)
    .exhaustive();
}

// Whether an allow holds a command to its first words and names no site, so it says nothing of where
// the command goes.
function isOpenCommand(rule: WordedRule): boolean {
  const destinations = rule.impact?.destinations;

  const namesSite =
    destinations === 'none' ||
    destinations?.some((entry) => entry.kind === 'host' || entry.kind === 'origin') === true;

  return !namesSite && (rule.checks ?? []).some((check) => check.op === 'first-words');
}

// An allow that lists no place at all covers an action that reaches a person too.
function renderReach(rule: WordedRule): string {
  return rule.impact?.destinations === undefined
    ? ' The command can contact any site and reach anyone.'
    : ' The command can contact any site.';
}
