import type { PlaceRef } from '@heynixie/policy/place';
import { placeLevels, toMark } from '@heynixie/policy/place';
import type { EffectDeclaration, RuleEntry } from '@heynixie/policy/rules';
import { pickLegacyRuleIDs, storedEffectNames } from '@heynixie/policy/rules';
import type { Kysely } from 'kysely';
import { z } from 'zod';
import { readSnapshotRules } from '../rule/read-rules-in-force';
import type { DefinitionsTables } from '../types';

const levelSchema = z.enum(placeLevels);

export interface LegacyPlaceRef {
  readonly placeID: string;
  readonly level: z.output<typeof levelSchema>;
}

export interface SnapshotPolicyRead {
  readonly rules: readonly RuleEntry[];
  readonly tools: ReadonlyMap<string, EffectDeclaration>;

  // each marked place of the snapshot's directory; an older snapshot's contacts read as places
  // marked known
  readonly places: readonly PlaceRef[];

  // The places that a snapshot of a release before the marks lists with a level, the unmarked ones
  // too, which hold the authority that the place rules hold now. Empty for a later snapshot.
  readonly legacyPlaces: readonly LegacyPlaceRef[];

  // the allow rules, by ID, that the snapshot reads as the 3 keywords for a call that does more
  // than read
  readonly legacyRules: readonly string[];

  // true for a snapshot of a release before the marks, which holds place levels and no place rule
  readonly isBeforeMarks: boolean;
}

const declarationSchema = z.object({
  name: z.string(),
  effects: z.enum(storedEffectNames).array(),
  destinations: z.string().array(),
  amount: z.string().nullable(),
  content: z.string().array(),
  results: z.record(z.string(), z.enum(['owner', 'owner_data', 'untrusted'])),
  requiresDestination: z.literal(true).exactOptional(),
});

// An entry of a snapshot before the marks holds a level, and a later one a mark.
const placeRefSchema = z.object({
  placeID: z.string(),
  trust: levelSchema.exactOptional(),
  mark: z.enum(['known', 'self']).exactOptional(),
  nameSequence: z.int().exactOptional(),
});

const formSchema = z.object({
  policy: z.object({
    tools: declarationSchema.array(),
    contacts: z.string().array().default([]),
    places: placeRefSchema.array().default([]),
    legacyRules: z.string().array().exactOptional(),
  }),
});

// A call runs under the snapshot it started with, so the reads name the snapshot, never the latest.
export async function readSnapshotPolicy(
  db: Kysely<unknown>,
  snapshotHash: string,
): Promise<SnapshotPolicyRead> {
  const stored = await readStoredSnapshotPolicy(db, snapshotHash);

  return stored ?? buildEmptyPolicy();
}

export async function readStoredSnapshotPolicy(
  db: Kysely<unknown>,
  snapshotHash: string,
): Promise<SnapshotPolicyRead | null> {
  const row = await db
    .$extendTables<DefinitionsTables>()
    .selectFrom('definition_snapshots')
    .select('form')
    .where('snapshot_hash', '=', snapshotHash)
    .executeTakeFirst();

  if (row === undefined) {
    return null;
  }

  const form = formSchema.parse(JSON.parse(row.form));

  const entries = await readSnapshotRules(db, snapshotHash);

  const rules = entries.map((entry) => ({
    id: entry.ruleID,
    revision: entry.revision,
    rule: entry.rule.rule,
  }));

  return {
    rules,
    tools: new Map(form.policy.tools.map((tool) => [tool.name, toDeclaration(tool)])),
    places: [
      ...form.policy.places.flatMap((place) => toPlaceRef(place)),
      ...form.policy.contacts.map(toKnownPlace),
    ],
    legacyPlaces: form.policy.places.flatMap((place) =>
      place.trust === undefined ? [] : [{ placeID: place.placeID, level: place.trust }],
    ),

    // a snapshot of a release before the destinations reads each such rule as it did then
    legacyRules: form.policy.legacyRules ?? pickLegacyRuleIDs(rules),
    isBeforeMarks: form.policy.legacyRules === undefined,
  };
}

export function buildEmptyPolicy(): SnapshotPolicyRead {
  return {
    rules: [],
    tools: new Map(),
    places: [],
    legacyPlaces: [],
    legacyRules: [],
    isBeforeMarks: false,
  };
}

function toDeclaration(tool: z.output<typeof declarationSchema>): EffectDeclaration {
  return {
    effects: tool.effects,
    destinations: tool.destinations,
    amount: tool.amount,
    content: tool.content,
    results: tool.results,
    ...(tool.requiresDestination === true ? { requiresDestination: true as const } : {}),
  };
}

function toPlaceRef(place: z.output<typeof placeRefSchema>): readonly PlaceRef[] {
  const mark = place.mark ?? (place.trust === undefined ? null : toMark(place.trust));

  return mark === null
    ? []
    : [
        {
          placeID: place.placeID,
          mark,
          ...(place.nameSequence === undefined ? {} : { nameSequence: place.nameSequence }),
        },
      ];
}

// an older snapshot's contact IDs are places marked known
function toKnownPlace(contactID: string): PlaceRef {
  return { placeID: contactID, mark: 'known' };
}

const legacyFormSchema = z.object({
  policy: z.object({ legacyRules: z.string().array().exactOptional() }),
});

export interface SnapshotLegacy {
  // true for a snapshot of a release before the marks, which holds place levels and no place rule
  readonly isBeforeMarks: boolean;

  // the allow rules, by ID, that the snapshot reads as the 3 keywords for a call that does more
  // than read
  readonly legacyRules: readonly string[];
}

// What a snapshot says about the old reading of rules, and nothing else of its form, so a seed can
// ask it of the snapshot in force. Null for a snapshot that is not stored.
export async function readSnapshotLegacy(
  db: Kysely<unknown>,
  snapshotHash: string,
): Promise<SnapshotLegacy | null> {
  const row = await db
    .$extendTables<DefinitionsTables>()
    .selectFrom('definition_snapshots')
    .select('form')
    .where('snapshot_hash', '=', snapshotHash)
    .executeTakeFirst();

  if (row === undefined) {
    return null;
  }

  const form = legacyFormSchema.parse(JSON.parse(row.form));
  const stored = form.policy.legacyRules;

  if (stored !== undefined) {
    return { isBeforeMarks: false, legacyRules: stored };
  }

  const entries = await readSnapshotRules(db, snapshotHash);

  const rules = entries.map((entry) => ({
    id: entry.ruleID,
    revision: entry.revision,
    rule: entry.rule.rule,
  }));

  return { isBeforeMarks: true, legacyRules: pickLegacyRuleIDs(rules) };
}
