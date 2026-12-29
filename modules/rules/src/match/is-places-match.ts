import { toMailAddress } from '@heynixie/mail-text';
import { parseAddress } from '@heynixie/place-form';
import { match } from 'ts-pattern';
import { PLACE_LIST_NAME } from '../constants.ts';
import type { HeldList, PlaceReach, RuledAction, RuledPlace } from '../types.ts';
import { isPatternMatch } from './is-pattern-match.ts';
import { isSiteKind } from './is-site-kind.ts';
import { normalizeAddress } from './normalize-address.ts';
import { normalizeHost } from './normalize-host.ts';
import { normalizeOrigin } from './normalize-origin.ts';

type HeldPlaces = Pick<RuledAction['impact'], 'destinations' | 'contacts'>;

// Whether a rule's list of places fits an action. An allow covers one only when each place fits, and
// reads a host as plain https there and nowhere else. An ask or a deny catches any one place, and
// reads a host as every way to reach it and its subdomains.
export function isPlacesMatch(
  listed: PlaceReach,
  held: HeldPlaces,
  isCovering: boolean,
  options: { readonly includePaymentFrames?: boolean } = {},
): boolean {
  if (listed === 'none') {
    return held.destinations.length === 0 && held.contacts !== 'any' && held.contacts.length === 0;
  }

  return isCovering
    ? isCovered(listed, held, options.includePaymentFrames === true)
    : isCaught(listed, held);
}

type Entry = Exclude<PlaceReach, 'none'>[number];

// A shop's checkout shows a payment frame of another site, which the card names and an allow for the
// shop needn't.
const PAYMENT_FRAME = 'payment-frame';

function isCovered(
  listed: readonly Entry[],
  held: HeldPlaces,
  includePaymentFrames: boolean,
): boolean {
  const destinations = includePaymentFrames
    ? held.destinations
    : held.destinations.filter((place) => place.kind !== PAYMENT_FRAME);

  const isFit = (place: RuledPlace) => listed.some((entry) => isEntryCovering(entry, place));
  const namesSites = listed.some((entry) => isSiteKind(entry.kind));
  const contacts = held.contacts;

  // With no destination either, the list says nothing of an action that can go anywhere.
  if (contacts === 'any') {
    return !namesSites && destinations.length > 0 && destinations.every((place) => isFit(place));
  }

  // Nothing is left but frames, if that, so a list of sites goes by what the action contacts. An action
  // that reaches no place at all fits no list: a rule for that says none.
  if (destinations.length === 0) {
    return namesSites && contacts.length > 0 && contacts.every((contact) => isFit(contact));
  }

  // A site is reached only by its contacts, so one whose contacts all fit is covered by them.
  const isSiteCovered = (place: RuledPlace): boolean => {
    const host = place.kind === 'host' ? normalizeHost(place.id) : null;
    const ways = contacts.filter((contact) => host !== null && toHost(contact) === host);

    return ways.length > 0 && ways.every((contact) => isFit(contact));
  };

  return (
    destinations.every((place) => isFit(place) || isSiteCovered(place)) &&
    (!namesSites || contacts.every((contact) => isFit(contact)))
  );
}

function isEntryCovering(entry: Entry, place: RuledPlace): boolean {
  if (entry.kind === 'origin' && isSiteKind(place.kind)) {
    return isRangeOf(entry, place) && isListed(entry, toOrigin(place), place.lists);
  }

  return entry.kind === place.kind && isListed(entry, toComparedID(place), place.lists);
}

function isRangeOf(entry: Entry, place: RuledPlace): boolean {
  const range = normalizeOrigin({ name: '', within: entry.within }).within;

  return range === (place.within ?? null);
}

// A name such as @known stands for a list that another feature keeps. A name that nothing keeps
// holds no place, and the editor flags it.
function isListed(entry: Entry, id: string, lists: readonly HeldList[] | undefined): boolean {
  return (
    entry.in === undefined ||
    entry.in.some((name) => {
      const pattern = toPattern(entry, name);
      const isWritten = isOriginEntry(entry) ? isOriginMatch : isPatternMatch;

      return PLACE_LIST_NAME.test(name)
        ? lists?.some((list) => list.name === name) === true
        : isWritten(pattern, id) || (entry.kind === 'address' && isSameAddress(pattern, id));
    })
  );
}

function toPattern(entry: Entry, name: string): string {
  if (isOriginEntry(entry)) {
    return normalizeOrigin({ name, within: undefined }).origin;
  }

  return toComparedID({ kind: entry.kind, id: name });
}

// A payment frame is named by its origin, so a rule may write one in the same ways.
function isOriginEntry(entry: Entry): boolean {
  return entry.kind === 'origin' || entry.kind === PAYMENT_FRAME;
}

// The one form of a host or an address, which a rule may write in another way.
function toComparedID(place: Pick<RuledPlace, 'kind' | 'id'>): string {
  return match(place.kind)
    .with('host', () => normalizeHost(place.id))
    .with('address', () => normalizeAddress(place.id))
    .otherwise(() => place.id);
}

const SITE_PATTERN = /^(?<site>[^/]*:\/\/(?:\[[^\]]*\]|[^:[\]]+))(?::(?<port>[\d*]+))?$/u;

// A pattern meets the port apart from the host, whose own digits and colons would else count for it.
// An origin leaves out its usual port, which a pattern with a port has to meet. Without one, only a
// pattern that ends in * runs on over any port.
function isOriginMatch(pattern: string, id: string): boolean {
  const wanted = SITE_PATTERN.exec(pattern)?.groups;
  const url = wanted === undefined ? null : URL.parse(id);
  const port = wanted?.['port'];

  if (wanted === undefined || url === null || (port === undefined && pattern.endsWith('*'))) {
    return isPatternMatch(pattern, id);
  }

  const usual = url.protocol === 'https:' ? '443' : '80';
  const reached = url.port === '' ? usual : url.port;

  return (
    isPatternMatch(wanted['site'] ?? '', `${url.protocol}//${url.hostname}`) &&
    isPatternMatch(port ?? usual, reached)
  );
}

function isSameAddress(pattern: string, id: string): boolean {
  return (
    (toMailAddress(pattern) !== null && parseAddress(pattern) === id) ||
    (toMailAddress(id) !== null && parseAddress(id) === pattern)
  );
}

function toOrigin(place: RuledPlace): string {
  return place.kind === 'origin'
    ? normalizeOrigin({ name: place.id, within: undefined }).origin
    : `https://${normalizeHost(place.id)}`;
}

// Null for a place that calls itself an origin and is none, which has no host.
function toHost(place: RuledPlace): string | null {
  if (place.kind !== 'origin') {
    return normalizeHost(place.id);
  }

  const host = URL.parse(place.id)?.hostname ?? '';

  return host === '' ? null : normalizeHost(host);
}

function isCaught(listed: readonly Entry[], held: HeldPlaces): boolean {
  const isFit = (place: RuledPlace) => listed.some((entry) => isEntryCatching(entry, place));
  const contacts = held.contacts === 'any' ? [] : held.contacts;

  const contacted = new Set(contacts.map((contact) => toHost(contact)));

  // The contacts say on which scheme, port and range a site is reached, so an origin meets those.
  const isReachFit = (place: RuledPlace) =>
    listed.some(
      (entry) =>
        !(entry.kind === 'origin' && place.kind === 'host' && contacted.has(toHost(place))) &&
        isEntryCatching(entry, place),
    );

  return (
    held.destinations.some((place) => isReachFit(place)) ||
    (held.contacts === 'any'
      ? listed.some(
          (entry) => isSiteKind(entry.kind) && entry.in === undefined && entry.within === undefined,
        )
      : held.contacts.some((contact) => isFit(contact)))
  );
}

function isEntryCatching(entry: Entry, place: RuledPlace): boolean {
  if (!isSiteKind(entry.kind) || !isSiteKind(place.kind)) {
    return (
      entry.kind === place.kind &&
      (isListed(entry, toComparedID(place), place.lists) || isSigmaCaught(entry, place))
    );
  }

  if (entry.kind === 'origin') {
    return (
      (entry.within === undefined || isRangeOf(entry, place)) &&
      isListed(entry, toOrigin(place), place.lists)
    );
  }

  const host = toHost(place);

  if (host === null) {
    return false;
  }

  return (
    isListed(entry, host, place.hostLists ?? place.lists) ||
    (entry.in ?? []).some(
      (name) => !PLACE_LIST_NAME.test(name) && host.endsWith(`.${normalizeHost(name)}`),
    )
  );
}

// The lower case of a Greek sigma goes by what follows it, so a pattern's last one can miss the same
// letter in an address. An allow keeps the two apart, because two domains can differ by it alone.
function isSigmaCaught(entry: Entry, place: RuledPlace): boolean {
  return (
    place.kind === 'address' &&
    (entry.in ?? []).some(
      (name) =>
        !PLACE_LIST_NAME.test(name) && isPatternMatch(foldSigmas(name), foldSigmas(place.id)),
    )
  );
}

function foldSigmas(address: string): string {
  return normalizeAddress(address).replaceAll('\u{3C2}', '\u{3C3}');
}
