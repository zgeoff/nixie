import { MAIL_ADDRESS_PATTERN, toMailAddress } from '@heynixie/mail-text';
import { match } from 'ts-pattern';
import { PLACE_LIST_NAME } from '../constants.ts';
import { collectRuleIssues } from '../match/collect-rule-issues.ts';
import { normalizeAddress } from '../match/normalize-address.ts';
import { normalizeHost } from '../match/normalize-host.ts';
import { normalizeOrigin } from '../match/normalize-origin.ts';
import { collectWiderPlaces } from './collect-wider-places.ts';

export type ParsedGrantPlaces =
  | { readonly kind: 'parsed'; readonly places: readonly string[] }
  | { readonly kind: 'invalid'; readonly sentence: string };

export interface KnownPlaces {
  readonly placeLists: ReadonlySet<string>;

  // Each kind of place that an action can reach. A card shows a kind as it is written, so any other word
  // there could read as a part of the card's own sentence.
  readonly kinds: ReadonlySet<string>;
}

// The places a grant may reach, each once and in the one form that rules compare, or why one of them is
// no place. A line is a kind and a place, or a kind alone for any place of it.
export function parseGrantPlaces(lines: readonly string[], known: KnownPlaces): ParsedGrantPlaces {
  const places = new Map<string, string>();

  for (const line of lines) {
    const read = parsePlace(line, known);

    if (read.kind === 'invalid') {
      return read;
    }

    const key = read.place.normalize('NFC');

    if (!places.has(key)) {
      places.set(key, read.place);
    }
  }

  return { kind: 'parsed', places: collectWidest([...places.values()]) };
}

// A kind, then a place with no break in it. Unicode counts the 2 joiners among the unseen marks.
const PLACE_LINE =
  /^(?<kind>[a-z\d]+(?:-[a-z\d]+)*)(?: +(?<id>[^\s\p{C}](?:[^\p{C}\p{Zl}\p{Zp}]|[\u{200C}\u{200D}])*))?$/iu;

// What shows as nothing or as a blank, so a place that holds it would read as another place.
const UNSEEN = /[\p{Default_Ignorable_Code_Point}\u{2800}]|(?! )\p{Zs}/u;

type ParsedPlace =
  | { readonly kind: 'parsed'; readonly place: string }
  | { readonly kind: 'invalid'; readonly sentence: string };

function parsePlace(line: string, known: KnownPlaces): ParsedPlace {
  const groups = PLACE_LINE.exec(line.trim())?.groups;
  const kind = groups?.['kind']?.toLowerCase();

  if (kind === undefined) {
    return toNoPlace(line);
  }

  if (kind === 'nowhere') {
    return {
      kind: 'invalid',
      sentence:
        '"nowhere" isn\'t a place. Leave places out for work that reaches no place outside nixie.',
    };
  }

  if (!known.kinds.has(kind)) {
    const kinds = [...known.kinds].join(', ');

    return {
      kind: 'invalid',
      sentence: `${JSON.stringify(line)} isn't a place: this grant doesn't support that kind of place. The kinds are ${kinds}.`,
    };
  }

  const written = groups?.['id'];

  if (written === undefined || /^\*+$/u.test(written)) {
    return { kind: 'parsed', place: kind };
  }

  const id = match(kind)
    .with('address', () => normalizeAddress(written))
    .with('host', 'repository-host', () => normalizeHost(written))
    .with(
      'origin',
      'payment-frame',
      () => normalizeOrigin({ name: written, within: undefined }).origin,
    )
    .otherwise(() => written);

  // A domain in another script can need an unseen joiner, and the card shows its ASCII form beside it.
  const read = kind === 'address' ? id.slice(0, id.lastIndexOf('@') + 1) : id;

  if (UNSEEN.test(read)) {
    return toNoPlace(line);
  }

  if (kind === 'address' && !isAddress(id)) {
    return toNoPlace(line);
  }

  if (PLACE_LIST_NAME.test(id) && !known.placeLists.has(id)) {
    return {
      kind: 'invalid',
      sentence: `No list of places is called ${id}. Write each place out, or use a list that exists.`,
    };
  }

  // The host of a repository is written as any other, so what no host can be is no repository's either.
  const checked = kind === 'repository-host' ? 'host' : kind;

  const [issue] = collectRuleIssues(
    { name: 'places', ruling: 'allow', impact: { destinations: [{ kind: checked, in: [id] }] } },
    {
      effects: new Set(),
      placeLists: known.placeLists,
      causeTypes: new Set(),
      actorIDs: new Set(),
    },
  );

  return issue === undefined
    ? { kind: 'parsed', place: `${kind} ${id}` }
    : { kind: 'invalid', sentence: `${JSON.stringify(line)} isn't a place: ${issue}.` };
}

function toNoPlace(line: string): ParsedPlace {
  return {
    kind: 'invalid',
    sentence: `${JSON.stringify(line)} isn't a place. Write its kind first, such as address sam@shop.example or host shop.example.`,
  };
}

const DOMAIN = /^[a-z\d*_-]+(?:\.[a-z\d*_-]+)*$/u;

// A card shows the ASCII form of a domain beside the address, so it holds nothing but a domain.
function isAddress(id: string): boolean {
  if (PLACE_LIST_NAME.test(id)) {
    return true;
  }

  const at = id.lastIndexOf('@');

  if (at === -1) {
    return false;
  }

  const domain = id.slice(at + 1);

  if (id.includes('*')) {
    const local = id.slice(0, at);
    const literal = local.replaceAll('*', '');

    return (
      (literal === '' ? local !== '' : MAIL_ADDRESS_PATTERN.test(`${literal}@mail.example`)) &&
      DOMAIN.test(normalizeHost(domain))
    );
  }

  const ascii = /[^ -~]/u.test(domain) ? normalizeHost(domain) : domain;

  return toMailAddress(`${id.slice(0, at)}@${ascii}`) !== null;
}

// The places without each one that another of them covers, which could read as a limit on it.
function collectWidest(places: readonly string[]): readonly string[] {
  const kept = new Set<string>();

  for (const place of places) {
    const others = places.filter(
      (other) =>
        other !== place &&
        (!other.startsWith('address ') || other.includes('*') || kept.has(other)),
    );

    if (collectWiderPlaces([place], others).length > 0) {
      kept.add(place);
    }
  }

  return [...kept];
}
