import type { Trigger } from '@heynixie/contract';
import type { DefinitionHold } from '@heynixie/tasks';
import { readDefinitionHold } from '@heynixie/tasks';
import { readSpentOneShots } from '@heynixie/triggers';
import type { Kysely } from 'kysely';
import invariant from 'tiny-invariant';
import type { DefinitionsTables } from '../types';
import type { OverlaidTaskDefinition } from '../utils/build-task-seed-plan';
import type { OutOfForce } from './pick-out-of-force';
import { pickOutOfForce } from './pick-out-of-force';
import type { TriggerViewOptions } from './read-definition-forms';
import { readDefinitionForms, readRenderedTrigger } from './read-definition-forms';
import { readTaskDefinitionsOverlay } from './read-task-definitions-overlay';

export interface DefinitionListing {
  readonly definitionID: string;

  // null when unreadable
  readonly name: string | null;
  readonly enabled: boolean;

  // false when disabled, spent, unreadable, or removed by a runtime change in force
  readonly isInForce: boolean;

  // why the definition is out of force, or null when it is in force
  readonly outOfForce: OutOfForce | null;

  // the key of the version is lost
  readonly isUnreadable: boolean;
  readonly trigger: Trigger | null;

  // null with no trigger or when unreadable
  readonly rendered: string | null;

  // why the user's own action holds every fire, or null; only for a definition in force
  readonly held: DefinitionHold | null;

  // null when out of force or held
  readonly next: string | null;
  readonly tools: readonly string[];
  readonly origin: 'definitions' | 'nixie';
}

// Every task definition the layer touches or the repo holds, in order of ID
export async function readDefinitionListings(
  db: Kysely<unknown>,
  options: TriggerViewOptions,
): Promise<readonly DefinitionListing[]> {
  const overlay = await readTaskDefinitionsOverlay(db);

  const removed = overlay.filter((definition) => definition.hash === null);

  const removals = await readRemovals(
    db,
    removed.map((definition) => definition.changeID),
  );

  const shownHash = (definitionID: string, hash: string | null): string | null =>
    hash ?? removals.get(definitionID)?.previousHash ?? null;

  const forms = await readDefinitionForms(
    db,
    overlay.flatMap((definition) => {
      const hash = shownHash(definition.definitionID, definition.hash);

      return hash === null ? [] : [hash];
    }),
  );

  const candidates = overlay.flatMap((definition) => {
    const trigger =
      definition.hash === null ? undefined : (forms.get(definition.hash)?.trigger ?? undefined);

    return trigger === undefined ? [] : [{ definitionID: definition.definitionID, trigger }];
  });

  const spent = await readSpentOneShots(db, candidates);

  const listed: DefinitionListing[] = [];

  for (const definition of overlay) {
    const hash = shownHash(definition.definitionID, definition.hash);
    const form = hash === null ? undefined : forms.get(hash);

    const rendered = await readRenderedTrigger(form?.trigger ?? null, options);

    const outOfForce = pickOutOfForce({
      removedBy: definition.hash === null ? getRemovalShortID(removals, definition) : null,
      isUnreadable: definition.isUnreadable,
      enabled: form?.enabled,
      isSpent: spent.has(definition.definitionID),
    });

    const isInForce = outOfForce === null;
    const held = isInForce ? await readDefinitionHold(db, definition.definitionID) : null;

    listed.push({
      definitionID: definition.definitionID,
      name: form?.name ?? null,
      enabled: form?.enabled ?? false,
      isInForce,
      outOfForce,
      held,
      isUnreadable: definition.isUnreadable,
      trigger: form?.trigger ?? null,
      rendered: rendered.rendered,
      next: isInForce && held === null ? rendered.next : null,
      tools: form?.tools ?? [],
      origin: definition.origin,
    });
  }

  return listed;
}

interface Removal {
  // the version in force just before the removal, so a removed definition keeps its name in the list
  readonly previousHash: string | null;
  readonly shortID: string;
}

// Each removal in force, by definition ID
async function readRemovals(
  db: Kysely<unknown>,
  changeIDs: readonly (string | null)[],
): Promise<ReadonlyMap<string, Removal>> {
  const ids = changeIDs.flatMap((changeID) => (changeID === null ? [] : [changeID]));

  if (ids.length === 0) {
    return new Map();
  }

  const rows = await db
    .$extendTables<DefinitionsTables>()
    .selectFrom('runtime_task_definitions')
    .select(['definition_id', 'previous_hash', 'short_id'])
    .where('change_id', 'in', ids)
    .execute();

  return new Map(
    rows.map((row) => [
      row.definition_id,
      { previousHash: row.previous_hash, shortID: row.short_id },
    ]),
  );
}

function getRemovalShortID(
  removals: ReadonlyMap<string, Removal>,
  definition: OverlaidTaskDefinition,
): string {
  const removal = removals.get(definition.definitionID);

  invariant(removal, `the removal of ${definition.definitionID} is in force`);

  return removal.shortID;
}
