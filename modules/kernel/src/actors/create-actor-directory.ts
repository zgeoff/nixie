import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { isSystemActorID } from '../authoring/system-actor.ts';
import type { SubjectRef } from '../core-tier/types.ts';
import { isCausedBy } from '../questions/decisions/is-caused-by.ts';
import type { Actor, DirectoryEntry, FindActor, ListActors, ListedActor } from '../types.ts';

interface Grantee {
  readonly actor: Actor;

  // The subject that all the actor's work ends with, or null for an installed actor, which never
  // retires.
  readonly lifetime: SubjectRef | null;
}

export interface ActorDirectory {
  // Who a capability for the asked actor goes to: an installed one as asked, an added one as the
  // lookup has it now. Throws for an actor that is retired or that nothing holds.
  readonly resolve: (asked: Actor) => Grantee;

  // The lifetime of an active added actor, or null for every other ID.
  readonly findLifetime: (actorID: string) => SubjectRef | null;

  // Whether work under the cause may go on as the actor: it is installed or a system actor, or the
  // lookup still names it active with a lifetime that the cause carries.
  readonly isBound: (actorID: string, cause: readonly SubjectRef[]) => boolean;

  // Whether the lookup still knows the added actor and says it is retired.
  readonly isRetired: (actorID: string) => boolean;

  // The added actors as the distribution lists them, without any that names an installed one.
  readonly listAdded: () => readonly ListedActor[];
}

// The installed actors and the ones the distribution adds. An installed or system ID is never looked
// up, so nothing the distribution adds can take its place.
export function createActorDirectory(
  installed: Iterable<Actor>,
  findActor: FindActor = findNoActor,
  listActors: ListActors = listNoActors,
  managedActorID?: string,
): ActorDirectory {
  const installedIDs = new Set([...installed].map((actor) => actor.id));

  const isFixed = (actorID: string) => installedIDs.has(actorID) || isSystemActorID(actorID);

  const findAdded: FindActor = (actorID) => {
    if (isFixed(actorID) && actorID !== managedActorID) {
      return findNoActor();
    }

    const entry = findActor(actorID);

    invariant(
      entry.state === 'missing' || entry.actor.id === actorID,
      () => `the lookup of the actor ${actorID} gave another actor`,
    );

    return entry;
  };

  return {
    resolve: (asked) => {
      const entry = findAdded(asked.id);

      if (installedIDs.has(asked.id) && entry.state === 'missing') {
        return { actor: asked, lifetime: null };
      }

      return match(entry)
        .with({ state: 'active' }, (active) => ({ actor: active.actor, lifetime: active.lifetime }))
        .with({ state: 'retired' }, () => {
          throw new Error(`the actor ${asked.id} is retired`);
        })
        .with({ state: 'missing' }, () => {
          throw new Error(`the actor ${asked.id} is not installed in this host`);
        })
        .exhaustive();
    },
    findLifetime: (actorID) => {
      const entry = findAdded(actorID);

      return entry.state === 'active' ? entry.lifetime : null;
    },
    isBound: (actorID, cause) => {
      if (isFixed(actorID) && actorID !== managedActorID) {
        return true;
      }

      const entry = findAdded(actorID);

      return entry.state === 'active' && isCausedBy(cause, entry.lifetime);
    },
    isRetired: (actorID) => findAdded(actorID).state === 'retired',
    listAdded: () => {
      const listed = listActors().filter(
        (entry) => !isFixed(entry.actor.id) || entry.actor.id === managedActorID,
      );

      const ids = new Set(listed.map((entry) => entry.actor.id));

      invariant(ids.size === listed.length, 'the listed actors name one actor twice');

      return listed;
    },
  };
}

function findNoActor(): DirectoryEntry {
  return { state: 'missing' };
}

function listNoActors(): readonly ListedActor[] {
  return [];
}
