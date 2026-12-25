import type { JsonObject } from '@heynixie/events';
import type { PlaceAddedBy, PlaceAddedClear, PlaceLevel } from '@heynixie/places';

// One row of v1's directory, with its removal joined in.
export interface V1PlaceRow {
  readonly placeID: string;
  readonly shortID: string;

  // contact is a contact you marked known in an older release, whose record holds its address
  readonly origin: 'added' | 'contact';
  readonly kind: 'site' | 'mail_domain' | 'address' | 'phone' | 'handle' | 'contact';

  // v1 also keeps the levels of an older release here, and blocked stands for an entry with no mark
  readonly trust: 'blocked' | 'known' | 'read' | 'act' | 'self';
  readonly addedBy: 'you' | 'proposal' | 'card' | 'seed' | 'nixie_own';

  // in clear for a site and a mail domain only
  readonly name: string | null;
  readonly domain: string | null;
  readonly hasSubdomains: boolean;
  readonly addedSequence: number;

  // the newest record that changed the entry
  readonly nameSequence: number | null;
  readonly isRemoved: boolean;
}

// A v1 record about one place.
export interface V1PlaceRecord {
  readonly sequence: number;
  readonly atMs: number;

  // null when only a sealed part named the place, and v1 no longer has its key
  readonly placeID: string | null;

  // the part in clear, which holds the domain and the name of a site or a mail domain
  readonly payload: Readonly<Record<string, unknown>>;

  // the opened sealed part, or null when there is none or its key is gone
  readonly fields: Readonly<Record<string, unknown>> | null;
}

// A rule in force that lists blocked places.
export interface V1BlockRule {
  readonly ruleID: string;

  // the rule's own JSON, or null when v1 holds no version of it
  readonly rule: string | null;

  // when the change in force was made, or null for a rule of the definitions folder
  readonly changedAtMs: number | null;
}

// A record of a change to one of the two block rules, whether the rule is still in force or not.
export interface V1BlockRuleChange {
  readonly sequence: number;
  readonly changeID: string;
  readonly ruleID: string;
  readonly changedBy: 'owner' | 'nixie';
  readonly reason: string;

  // whether the record holds the rule as it then was; a removal of the rule holds none
  readonly hasRule: boolean;
}

export interface V1PlaceSource {
  readonly rows: readonly V1PlaceRow[];
  readonly removalCount: number;
  readonly records: readonly V1PlaceRecord[];
  readonly blockRules: readonly V1BlockRule[];
  readonly blockRuleChanges: readonly V1BlockRuleChange[];
  readonly headAtMs: number;
}

export interface PlannedPlace {
  // the one text of the place that nixie keeps
  readonly text: string;
  readonly kind: PlaceAddedClear['kind'];
  readonly level: PlaceLevel;
  readonly name: string | null;
  readonly addedBy: PlaceAddedBy;
  readonly atMs: number;

  // the v1 entry whose IDs the place keeps, or null for a block that the directory has no entry for
  readonly entry: { readonly placeID: string; readonly shortID: string } | null;

  // the v1 records that hold a copy of the place's words, oldest first
  readonly sequences: readonly number[];
}

export interface Refusal {
  readonly code: string;
  readonly detail: string;
}

export interface Excluded {
  readonly table: string;
  readonly rows: number;
  readonly reason: string;
}

export interface PlacePlan {
  // the oldest first
  readonly places: readonly PlannedPlace[];

  // All that the history keeps of each change to a block rule, and of each record that holds words of a
  // place that doesn't come in, by the sequence of the v1 record.
  readonly historyPayloads: ReadonlyMap<number, JsonObject>;

  // whether an answer in an old conversation may name a place that v1 blocked
  readonly hasOldBlocks: boolean;
  readonly refusals: readonly Refusal[];
  readonly excluded: readonly Excluded[];
}
