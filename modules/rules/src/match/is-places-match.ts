import { PLACE_LIST_NAME } from '../constants.ts';
import type { MatchFields, RuledAction, RuledPlace } from '../types.ts';
import { isPatternMatch } from './is-pattern-match.ts';
import { normalizeHost } from './normalize-host.ts';

type DestinationList = NonNullable<NonNullable<MatchFields['impact']>['destinations']>;

type HeldPlaces = Pick<RuledAction['impact'], 'destinations' | 'contacts'>;

// Whether a rule's list of places fits an action. An allow covers one only when each place fits, and
// reads a host as plain https there and nowhere else. An ask or a deny catches any one place, and
// reads a host as every way to reach it and its subdomains.
export function isPlacesMatch(
  listed: DestinationList,
  held: HeldPlaces,
  isCovering: boolean,
): boolean {
  if (listed === 'none') {
    return held.destinations.length === 0 && held.contacts !== 'any' && held.contacts.length === 0;
  }

  return isCovering ? isCovered(listed, held) : isCaught(listed, held);
}

type Entry = Exclude<DestinationList, 'none'>[number];

function isCovered(listed: readonly Entry[], held: HeldPlaces): boolean {
  const isFit = (place: RuledPlace) => listed.some((entry) => isEntryCovering(entry, place));
  const namesSites = listed.some((entry) => isSiteKind(entry.kind));
  const contacts = held.contacts;

  // With no destination either, the list says nothing of an action that can go anywhere.
  if (contacts === 'any') {
    return (
      !namesSites &&
      held.destinations.length > 0 &&
      held.destinations.every((place) => isFit(place))
    );
  }

  // A site is reached only by its contacts, so one whose contacts all fit is covered by them.
  const isSiteCovered = (place: RuledPlace): boolean => {
    const host = place.kind === 'host' ? normalizeHost(place.id) : null;
    const ways = contacts.filter((contact) => toHost(contact) === host);

    return ways.length > 0 && ways.every((contact) => isFit(contact));
  };

  return (
    held.destinations.every((place) => isFit(place) || isSiteCovered(place)) &&
    (!namesSites || contacts.every((contact) => isFit(contact)))
  );
}

function isEntryCovering(entry: Entry, place: RuledPlace): boolean {
  if (entry.kind === 'origin' && isSiteKind(place.kind)) {
    return entry.within === place.within && isListed(entry, toOrigin(place), place.lists);
  }

  const id = place.kind === 'host' ? normalizeHost(place.id) : place.id;

  return entry.kind === place.kind && isListed(entry, id, place.lists);
}

function isSiteKind(kind: string): boolean {
  return kind === 'host' || kind === 'origin';
}

// A name such as @known stands for a list that another feature keeps. A name that nothing keeps
// holds no place, and the editor flags it.
function isListed(entry: Entry, id: string, lists: readonly string[] | undefined): boolean {
  return (
    entry.in === undefined ||
    entry.in.some((name) => {
      const pattern = entry.kind === 'host' ? normalizeHost(name) : name;

      return PLACE_LIST_NAME.test(name)
        ? lists?.includes(name) === true
        : isPatternMatch(pattern, id);
    })
  );
}

function toOrigin(place: RuledPlace): string {
  return place.kind === 'origin' ? place.id : `https://${normalizeHost(place.id)}`;
}

function toHost(place: RuledPlace): string {
  const host = place.kind === 'origin' ? new URL(place.id).hostname : place.id;

  return normalizeHost(host);
}

function isCaught(listed: readonly Entry[], held: HeldPlaces): boolean {
  const isFit = (place: RuledPlace) => listed.some((entry) => isEntryCatching(entry, place));

  return (
    held.destinations.some((place) => isFit(place)) ||
    (held.contacts === 'any'
      ? listed.some(
          (entry) => isSiteKind(entry.kind) && entry.in === undefined && entry.within === undefined,
        )
      : held.contacts.some((contact) => isFit(contact)))
  );
}

function isEntryCatching(entry: Entry, place: RuledPlace): boolean {
  if (!isSiteKind(entry.kind) || !isSiteKind(place.kind)) {
    return entry.kind === place.kind && isListed(entry, place.id, place.lists);
  }

  if (entry.kind === 'origin') {
    return (
      (entry.within === undefined || entry.within === place.within) &&
      isListed(entry, toOrigin(place), place.lists)
    );
  }

  const host = toHost(place);

  return (
    isListed(entry, host, place.hostLists ?? place.lists) ||
    (entry.in ?? []).some(
      (name) => !PLACE_LIST_NAME.test(name) && host.endsWith(`.${normalizeHost(name)}`),
    )
  );
}
