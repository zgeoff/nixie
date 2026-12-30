import { formatLocalTime } from '../../../system/questions/format-local-time.ts';
import { parseLocalTime } from '../../../system/questions/parse-local-time.ts';
import { isSameValue } from '../../../system/utils/is-same-value.ts';
import { formatCheckValue } from './format-check-value.ts';
import { parseLines } from './parse-lines.ts';
import { parsePartOfLines } from './parse-part-of-lines.ts';
import { parsePlaceLines } from './parse-place-lines.ts';
import type { AgentChoice, RuleDraft, RuleInput } from './types.ts';

// A rule as the form shows it. What an input can't say again exactly, such as a place with a network
// range, stays in the JSON of everything else, so saving the rule never drops or changes it.
export function buildRuleDraft(
  body: RuleInput,
  zone: string,
  bareType: string | null,
  choices: readonly AgentChoice[],
): RuleDraft {
  const {
    name,
    ruling,
    agents,
    effects,
    cause,
    subjects,
    expiresAtMs,
    checks,
    note,
    impact,
    ...others
  } = body;

  const isListed = (id: string): boolean =>
    choices.some((choice) => choice.id === id || choice.agentID === id);

  const unlisted = (agents ?? []).filter((id) => !isListed(id));
  const { destinations, price, ...otherImpact } = impact ?? {};
  const effectsText = (effects ?? []).join('\n');
  const isEffectsShown = isSameValue(parseLines(effectsText), effects ?? []);

  const partOf = [
    ...(cause ?? []),
    ...(subjects ?? []).map((subject) => formatSubjectLine(subject, bareType)),
  ].join('\n');

  const isPartOfShown = isSameValue(parsePartOfLines(partOf, bareType), {
    ...(cause === undefined ? {} : { cause }),
    ...(subjects === undefined ? {} : { subjects }),
  });

  const places = formatPlaces(destinations);
  const isPlacesShown = isSameValue(parsePlaceLines(places), destinations);

  const isPriceShown =
    price === undefined || (price.over === undefined && (price.atMost ?? -1) >= 0);

  const ends = expiresAtMs === undefined ? '' : formatLocalTime(expiresAtMs, zone);
  const isEndShown = expiresAtMs === undefined || parseLocalTime(ends, zone) === expiresAtMs;

  const restImpact = {
    ...otherImpact,
    ...(isPlacesShown ? {} : { destinations }),
    ...(isPriceShown ? {} : { price }),
  };

  const rest = {
    ...others,
    ...(unlisted.length === 0 ? {} : { agents: unlisted }),
    ...(isEffectsShown ? {} : { effects }),
    ...(isPartOfShown ? {} : { cause, subjects }),
    ...(isEndShown ? {} : { expiresAtMs }),
    ...(Object.keys(restImpact).length === 0 ? {} : { impact: restImpact }),
  };

  return {
    name,
    ruling,
    agents: (agents ?? []).filter((id) => isListed(id)),
    effects: isEffectsShown ? effectsText : '',
    places: isPlacesShown ? places : '',
    partOf: isPartOfShown ? partOf : '',
    price: isPriceShown && price?.atMost !== undefined ? String(price.atMost) : '',
    ends: isEndShown ? ends : '',
    checks: (checks ?? []).map((check) => ({
      arg: check.arg,
      op: check.op,
      value: formatCheckValue(check),
      original: check,
    })),
    note: note ?? '',
    rest: Object.keys(rest).length === 0 ? '' : JSON.stringify(rest, null, 2),
  };
}

// An ID with a space or a dot would read back as something else, so it keeps its type.
function formatSubjectLine(
  subject: NonNullable<RuleInput['subjects']>[number],
  bareType: string | null,
): string {
  return subject.type === bareType && !/[\s.]/u.test(subject.id)
    ? subject.id
    : `${subject.type} ${subject.id}`;
}

function formatPlaces(destinations: NonNullable<RuleInput['impact']>['destinations']): string {
  if (destinations === undefined) {
    return '';
  }

  if (destinations === 'none') {
    return 'nowhere';
  }

  return destinations
    .flatMap((entry) =>
      entry.in === undefined ? [entry.kind] : entry.in.map((place) => `${entry.kind} ${place}`),
    )
    .join('\n');
}
