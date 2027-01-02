import { isRecord } from '@zgeoff/std';
import { parseLocalTime } from '../../../system/questions/parse-local-time.ts';
import { parseCheckValue } from './parse-check-value.ts';
import { parseLines } from './parse-lines.ts';
import { parsePartOfLines } from './parse-part-of-lines.ts';
import { parsePlaceLines } from './parse-place-lines.ts';
import type { RuleDraft, RuleInput } from './types.ts';

export type BuiltRule =
  | { readonly kind: 'built'; readonly body: RuleInput }
  | { readonly kind: 'invalid'; readonly message: string };

// The rule that the form says. An empty field leaves its key out, so the rule is open on that field.
// Only what the form alone can know is checked here; nixie checks the rest when you test or save it.
export function buildRuleBody(draft: RuleDraft, zone: string): BuiltRule {
  if (draft.name.trim() === '') {
    return { kind: 'invalid', message: 'Give the rule a name.' };
  }

  const rest = parseRest(draft.rest);

  if (rest === null) {
    return { kind: 'invalid', message: 'Everything else must be a JSON object.' };
  }

  const price = draft.price.trim() === '' ? null : Number(draft.price);

  if (price !== null && !(Number.isFinite(price) && price >= 0)) {
    return { kind: 'invalid', message: 'Write the price as a number of dollars.' };
  }

  const expiresAtMs = draft.ends === '' ? null : parseLocalTime(draft.ends, zone);

  if (draft.ends !== '' && expiresAtMs === null) {
    return { kind: 'invalid', message: 'Pick a date and a time for the end.' };
  }

  const partOf = parsePartOfLines(draft.partOf);

  if (partOf === null) {
    return {
      kind: 'invalid',
      message: 'Start each line of Part of with a type, as in threads.thread.',
    };
  }

  const effects = parseLines(draft.effects);
  const destinations = parsePlaceLines(draft.places);

  // A row with nothing in it says nothing. One for left-out says something with no value.
  const rows = draft.checks.filter(
    (check) => check.op === 'left-out' || check.arg.trim() !== '' || check.value.trim() !== '',
  );

  if (rows.some((check) => check.arg.trim() === '')) {
    return {
      kind: 'invalid',
      message: 'Say which argument each check looks at, or remove the check.',
    };
  }

  const checks = rows.map((check) => parseCheckValue(check));
  const unparsed = checks.find((check) => check === null);

  if (unparsed === null) {
    return { kind: 'invalid', message: 'A check for lt or gt compares a number.' };
  }

  const unlisted = rest['agents'] ?? [];

  if (!Array.isArray(unlisted)) {
    return { kind: 'invalid', message: 'The agents in everything else must be a list.' };
  }

  const unread = unlisted.filter((id) => typeof id !== 'string');

  if (unread.length > 0) {
    return { kind: 'invalid', message: 'Each agent in everything else must be an ID as text.' };
  }

  const agents = [...draft.agents, ...unlisted.filter((id) => typeof id === 'string')];

  const impact = {
    ...(draft.changesData === undefined ? {} : { changesData: draft.changesData }),
    ...(draft.undoable === undefined ? {} : { undoable: draft.undoable }),
    ...(draft.widensAccess === undefined ? {} : { widensAccess: draft.widensAccess }),
    ...(destinations === undefined ? {} : { destinations }),
    ...(price === null ? {} : { price: { atMost: price } }),
  };

  const own = {
    name: draft.name.trim(),
    ruling: draft.ruling,
    ...(effects.length === 0 ? {} : { effects }),
    ...partOf,
    ...(expiresAtMs === null ? {} : { expiresAtMs }),
    ...(checks.length === 0 ? {} : { checks: checks.filter((check) => check !== null) }),
    ...(draft.note.trim() === '' ? {} : { note: draft.note.trim() }),
  };

  const restImpact = rest['impact'] ?? {};

  if (!isRecord(restImpact)) {
    return { kind: 'invalid', message: 'The impact in everything else must be a JSON object.' };
  }

  const twice = [
    ...Object.keys(own).filter((name) => Object.hasOwn(rest, name)),
    ...Object.keys(impact).filter((name) => Object.hasOwn(restImpact, name)),
  ];

  if (twice.length > 0) {
    return {
      kind: 'invalid',
      message: `Everything else also holds ${twice.join(' and ')}. Say it in one place.`,
    };
  }

  const { agents: _agents, impact: _impact, ...others } = rest;
  const wholeImpact = { ...restImpact, ...impact };

  return {
    kind: 'built',
    body: {
      ...others,
      ...own,
      ...(agents.length === 0 ? {} : { agents }),
      ...(Object.keys(wholeImpact).length === 0 ? {} : { impact: wholeImpact }),
    },
  };
}

function parseRest(text: string): Readonly<Record<string, unknown>> | null {
  if (text.trim() === '') {
    return {};
  }

  try {
    const value: unknown = JSON.parse(text);

    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
}
