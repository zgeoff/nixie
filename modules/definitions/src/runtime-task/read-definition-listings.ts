import type { Trigger } from '@heynixie/contract';
import type { DefinitionHold } from '@heynixie/tasks/task';
import { readDefinitionHold } from '@heynixie/tasks/task';
import { readSpentOneShots } from '@heynixie/triggers/source';
import type { Kysely } from 'kysely';
import { match } from 'ts-pattern';
import type { DefinitionsTables } from '../types';
import type { TriggerViewOptions } from './read-definition-forms';
import { readDefinitionForms, readRenderedTrigger } from './read-definition-forms';
import { readTaskDefinitionsOverlay } from './read-task-definitions-overlay';

export type OutOfForce = 'disabled' | 'spent' | 'removed' | 'unreadable';

export interface DefinitionListing {
  readonly definitionID: string;

  // null when unreadable
  readonly name: string | null;
  readonly enabled: boolean;

  readonly isInForce: boolean;
  readonly outOfForce: OutOfForce | null;

  // a short ID, because the model reads it
  readonly removedBy: string | null;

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
      isRemoved: definition.hash === null,
      isUnreadable: definition.isUnreadable || form === undefined,
      isEnabled: form?.enabled === true,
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
      removedBy:
        definition.hash === null ? (removals.get(definition.definitionID)?.shortID ?? null) : null,
      held,
      isUnreadable: outOfForce === 'unreadable',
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
  // the version in force just before the removal, so a removed definition keeps its name in the
  // list
  readonly previousHash: string | null;
  readonly shortID: string;
}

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

interface OutOfForceInput {
  readonly isRemoved: boolean;
  readonly isUnreadable: boolean;
  readonly isEnabled: boolean;
  readonly isSpent: boolean;
}

// A removal hides the other reasons, because the form shown is the one in force before it
function pickOutOfForce(input: OutOfForceInput): OutOfForce | null {
  return match(input)
    .returnType<OutOfForce | null>()
    .with({ isRemoved: true }, () => 'removed')
    .with({ isUnreadable: true }, () => 'unreadable')
    .with({ isEnabled: false }, () => 'disabled')
    .with({ isSpent: true }, () => 'spent')
    .with({ isSpent: false }, () => null)
    .exhaustive();
}
