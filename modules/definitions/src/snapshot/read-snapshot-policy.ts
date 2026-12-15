import type { PlaceRef } from '@heynixie/policy/place';
import { storedPlaceLevels, toMark } from '@heynixie/policy/place';
import type { EffectDeclaration, RuleEntry } from '@heynixie/policy/rules';
import { storedEffectNames } from '@heynixie/policy/rules';
import type { Kysely } from 'kysely';
import { z } from 'zod';
import { readSnapshotRules } from '../rule/read-rules-in-force';
import type { DefinitionsTables } from '../types';

const levelSchema = z.enum(storedPlaceLevels);

export interface SnapshotPolicyRead {
  readonly rules: readonly RuleEntry[];
  readonly tools: ReadonlyMap<string, EffectDeclaration>;

  // each marked place of the snapshot's directory; an older snapshot's contacts read as places
  // marked known
  readonly places: readonly PlaceRef[];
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
  };
}

export function buildEmptyPolicy(): SnapshotPolicyRead {
  return {
    rules: [],
    tools: new Map(),
    places: [],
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
