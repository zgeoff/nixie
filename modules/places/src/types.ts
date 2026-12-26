import type { Actor, FeatureKit, WiredReadPort } from '@heynixie/kernel';

interface Site {
  readonly kind: 'site';
  readonly host: string;
  readonly hasSubdomains: boolean;
}

interface MailDomain {
  readonly kind: 'mail-domain';
  readonly host: string;
  readonly hasSubdomains: boolean;
}

interface Address {
  readonly kind: 'address';
  readonly address: string;
}

interface PhoneNumber {
  readonly kind: 'number';
  readonly number: string;
}

// What an entry names, which may cover many places.
export type Place = Site | MailDomain | Address | PhoneNumber;

// One place that an action can reach.
export type ReachedPlace = (Site & { readonly hasSubdomains: false }) | Address | PhoneNumber;

export type PlaceKind = Place['kind'];

export type PlaceLevel = 'known' | 'blocked';

export type ParsedPlace =
  | { readonly kind: 'place'; readonly place: Place }
  | { readonly kind: 'unreadable' }
  | { readonly kind: 'public-suffix' };

// Who added an entry: you, your press of Mark known on a card, or your yes to a proposal.
export type PlaceAddedBy = 'you' | 'card' | 'proposal';

// One of your own places, such as an address of a mailbox you connected.
export interface OwnPlace {
  readonly place: string;

  // the seq of the event that made it yours
  readonly sinceSeq: number;
}

export interface PlacesOptions {
  // Whether the actor is you, on your own page.
  readonly isYou: (actor: Actor) => boolean;

  // Your own places, read live from each feature that has some.
  readonly own: readonly WiredReadPort<[], readonly OwnPlace[]>[];

  // Takes every known secret out of a text. A query compares with the scrubbed text of each place.
  readonly scrubText: (text: string) => string;

  // Whether the assistant acts in a browser now, which could be showing your page. Left out: never.
  readonly readIsActing?: WiredReadPort<[], boolean>;

  // The kinds of place that the lists and the card's choice read as a site. ['host'] when left out.
  readonly hostKinds?: readonly string[];
}

interface PlacesTable {
  place_id: string;
  kind: PlaceKind;
  level: PlaceLevel;
  key: string;

  // the seq of the event that set the level
  level_seq: number;
  added_event_id: string;

  // the event that holds the name, or null once that event was erased by itself, and its seq
  name_event_id: string | null;
  name_seq: number;
  added_by: PlaceAddedBy;
  added_at_ms: number;
}

export interface PlacesTables {
  places_places: PlacesTable;
}

export type PlaceRow = Readonly<PlacesTable>;

export interface PlacesScope {
  readonly name: 'places';
  readonly tables: PlacesTables;
  readonly subjects: 'places.place';
}

export type PlacesKit = FeatureKit<PlacesScope>;

// The events. The import writes them too. The clear part holds no word of yours: the key is a digest that
// only this nixie's root key can make.
export interface PlaceAddedClear {
  readonly kind: PlaceKind;
  readonly level: PlaceLevel;
  readonly key: string;
  readonly addedBy: PlaceAddedBy;
}

export interface PlaceAddedPayload {
  readonly place: string;
  readonly name: string | null;
}

export interface PlaceChangedClear {
  readonly level?: PlaceLevel;

  // whether the payload holds a new name, which an erased event could no longer say
  readonly isRenamed?: true;
}

export interface PlaceChangedPayload {
  readonly name?: string | null;
}
