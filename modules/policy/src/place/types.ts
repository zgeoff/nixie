// A destination is one concrete place: what a call reaches.
export type Destination =
  | { readonly kind: 'site'; readonly domain: string }
  | { readonly kind: 'address'; readonly address: string }
  | { readonly kind: 'phone'; readonly e164: string }
  | { readonly kind: 'handle'; readonly channel: string; readonly id: string };

// A place key is what an entry stores. It may cover many destinations.
export type PlaceKey =
  | { readonly kind: 'site'; readonly domain: string; readonly subdomains: boolean }
  | { readonly kind: 'address'; readonly address: string }
  | { readonly kind: 'mail_domain'; readonly domain: string; readonly subdomains: boolean }
  | { readonly kind: 'phone'; readonly e164: string }
  | { readonly kind: 'handle'; readonly channel: string; readonly id: string }
  | { readonly kind: 'raw'; readonly value: string };

export const placeKeyKinds = [
  'site',
  'address',
  'mail_domain',
  'phone',
  'handle',
  'raw',
] as const satisfies readonly PlaceKey['kind'][];

// The levels that an older release gave each entry, read and act included. A stored record or
// snapshot of that release still holds one, so the readers decode every value, and read and act both
// read as known. Nothing writes read or act.
export const storedPlaceLevels = ['blocked', 'known', 'read', 'act', 'self'] as const;

export type StoredPlaceLevel = (typeof storedPlaceLevels)[number];

// The levels a place has now. blocked is the one that a place rule carries, known and self are
// marks.
export const placeLevels = ['blocked', 'known', 'self'] as const;

export type PlaceLevel = (typeof placeLevels)[number];

// What the directory records about an entry: a fact that a rule's keyword reads, never a level.
// known is a place you know, such as a contact, and self is one of your own addresses, numbers or
// handles.
export const directoryMarks = ['known', 'self'] as const;

export type DirectoryMark = (typeof directoryMarks)[number];

export const placeAddedByValues = ['you', 'proposal', 'card', 'seed', 'nixie_own'] as const;

export type PlaceAddedBy = (typeof placeAddedByValues)[number];

export interface Place {
  readonly placeID: string;
  readonly shortID: string;
  readonly key: PlaceKey;
  readonly mark: DirectoryMark | null;
  readonly name: string | null;
  readonly addedBy: PlaceAddedBy;
}

// What a destination looks like to the matcher: the parsed form, and the string as declared.
export interface DestinationText {
  readonly parsed: Destination | null;
  readonly raw: string;
}

// A site or mail domain entry of the directory that the seed may have added.
export interface SeedPlaceRow {
  readonly placeID: string;
  readonly key: Extract<PlaceKey, { kind: 'site' | 'mail_domain' }>;
  readonly mark: DirectoryMark | null;
  readonly name: string | null;
  readonly addedBy: string;

  // true when a places.changed record named the entry since it was added
  readonly isChanged: boolean;
}

export interface PlacesSeedAdd {
  readonly placeID: string;
  readonly shortID: string;
  readonly key: Extract<PlaceKey, { kind: 'site' | 'mail_domain' }>;
  readonly mark: 'known' | null;
  readonly name: string | null;
}

export interface PlacesSeedPlan {
  readonly adds: readonly PlacesSeedAdd[];
  readonly removes: readonly string[];
}

// The part of a place the decision point reads from a snapshot's directory.
export interface PlaceEntry {
  readonly placeID: string;
  readonly shortID: string;
  readonly key: PlaceKey;
  readonly mark: DirectoryMark | null;
}
