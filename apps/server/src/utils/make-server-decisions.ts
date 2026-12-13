import type { LegacyPlaceRef } from '@heynixie/definitions';
import { makeSnapshotPolicyReader, readDefinitionDestinations } from '@heynixie/definitions';
import type { Log } from '@heynixie/log/records';
import type { PolicyPlace } from '@heynixie/policy/place';
import { buildPlaceRules, parsePlace, readPlaces } from '@heynixie/policy/place';
import type { DecisionPoint, EffectDeclaration, RuleEntry } from '@heynixie/policy/rules';
import { makeDecisionPoint } from '@heynixie/policy/rules';
import { readPolicyPlaces } from './read-policy-places';

export type DecisionPointFactory = (
  findDeclaration: (tool: string) => EffectDeclaration | null,
) => DecisionPoint;

export interface ServerDecisionsOptions {
  readonly assistantEmail?: string | undefined;
  readonly log: Log;

  // The address of an account that is you, by the reference of one address a Google connection
  // kept, which a renewal never changes. Null once the account is gone, and a forget of the
  // connection takes every address away: the snapshot holds the reference, never the address.
  readonly readOwnerAddress: (reference: string) => Promise<string | null>;
}

export function makeServerDecisions(options: ServerDecisionsOptions): DecisionPointFactory {
  const readPolicy = makeSnapshotPolicyReader(options.log.writer.db);

  return (findDeclaration) =>
    makeDecisionPoint({
      findDeclaration,
      assistantEmail: options.assistantEmail,
      readInputs: async (snapshot) => {
        const read = await readPolicy(snapshot);
        const stored = await readPolicyPlaces(options.log, read.places);
        const placeRules = await readLegacyPlaceRules(options.log, read.legacyPlaces);

        const held = new Set(stored.map((place) => place.placeID));

        const references = read.places
          .filter((place) => place.mark === 'self' && !held.has(place.placeID))
          .map((place) => place.placeID);

        const addresses = await Promise.all(
          references.map((reference) => options.readOwnerAddress(reference)),
        );

        const places: readonly PolicyPlace[] = [...stored, ...buildOwnPlaces(addresses)];

        return {
          rules: [...read.rules, ...placeRules],
          places,
          tools: read.tools,
          legacyRules: read.legacyRules,
        };
      },
      readTaskDestinations: (definitionHash) =>
        readDefinitionDestinations(options.log.writer.db, definitionHash),
    });
}

// A snapshot of a release before the marks holds each place with a level, and no place rule. Its
// calls decide as they did, under the place rules that those levels stand for.
async function readLegacyPlaceRules(
  log: Log,
  legacy: readonly LegacyPlaceRef[],
): Promise<readonly RuleEntry[]> {
  if (legacy.length === 0) {
    return [];
  }

  const stored = await readPlaces(log, { placeIDs: legacy.map((place) => place.placeID) });

  const levels = new Map(legacy.map((place) => [place.placeID, place.level]));

  const leveled = stored.flatMap((place) => {
    const level = levels.get(place.placeID);

    return level === undefined ? [] : [{ key: place.key, level }];
  });

  return buildPlaceRules(leveled).map((built) => ({
    id: built.id,
    revision: 0,
    rule: { id: built.id, ...built.rule },
  }));
}

// Each account that is you is a place at self that holds no record, and a call decides under the
// accounts its snapshot lists. Every one takes the same ID, because a decision stores the ID of each
// place it used and an address must stay out of the log.
const ownPlaceID = 'self';

function buildOwnPlaces(addresses: readonly (string | null)[]): readonly PolicyPlace[] {
  return addresses.flatMap((address) => {
    if (address === null || address === '') {
      return [];
    }

    const parsed = parsePlace(address);

    return [
      {
        placeID: ownPlaceID,
        shortID: 'self',
        key: parsed?.kind === 'address' ? parsed : ({ kind: 'raw', value: address } as const),
        mark: 'self' as const,
        name: null,
      },
    ];
  });
}
