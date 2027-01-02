import { parseStored } from '@heynixie/events';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { CAUSE_STOPPED } from '../act/constants.ts';
import { parseActionClear } from '../act/parse-action-clear.ts';
import { isSystemActorID } from '../authoring/system-actor.ts';
import type { MemoryProjection, SubjectRef } from '../core-tier/types.ts';
import { isCausedBy } from '../questions/decisions/is-caused-by.ts';
import type { Actor, ActorGrant, ListedActor } from '../types.ts';

export interface ActorDirectory {
  readonly projection: MemoryProjection;
  readonly install: (actors: Iterable<Actor>) => void;
  readonly resolve: (id: string) => { readonly actor: Actor; readonly grant: SubjectRef | null };
  readonly has: (id: string) => boolean;
  readonly findGrant: (id: string) => SubjectRef | null;
  readonly isBound: (id: string, cause: readonly SubjectRef[]) => boolean;
  readonly isImported: (id: string) => boolean;
  readonly isRetired: (id: string) => boolean;
  readonly list: () => readonly ListedActor[];
}

const identity = z.object({ label: z.string() });

export function createActorDirectory(
  findGrant?: (actorID: string) => ActorGrant | null,
): ActorDirectory {
  const actors = new Map<string, Actor>();
  const imported = new Set<string>();
  const retired = new Set<string>();

  const remember = (actor: Actor) => {
    invariant(!isSystemActorID(actor.id) && !actors.has(actor.id), 'actor IDs are unique');

    actors.set(actor.id, actor);
  };

  const stop = (event: Parameters<MemoryProjection['forget']>[0]) => {
    const cause = parseActionClear(CAUSE_STOPPED, event.clear).cause;

    if (cause.type === 'kernel.actor') {
      retired.add(cause.id);
    }
  };

  const current = (actor: Actor) => {
    const grant = findGrant?.(actor.id);

    return {
      actor: grant === null || grant === undefined ? actor : { id: actor.id, label: grant.label },
      grant: grant?.subject ?? null,
    };
  };

  return {
    projection: {
      name: 'kernel-actors',
      kinds: ['kernel.actor-created', CAUSE_STOPPED],
      apply: (event) => {
        if (event.kind === CAUSE_STOPPED) {
          stop(event);
        } else {
          const label = parseStored(event.kind, identity, event.data).label;

          remember({ id: event.subject.id, label });

          if (event.clear['imported'] === true) {
            imported.add(event.subject.id);
          }
        }
      },
      forget: (event) => {
        if (event.kind === CAUSE_STOPPED) {
          stop(event);
        } else {
          retired.add(event.subject.id);
        }
      },
      clear: () => {
        actors.clear();
        retired.clear();
        imported.clear();
      },
    },
    install: (named) => {
      for (const actor of named) {
        remember(actor);
      }
    },
    resolve: (id) => {
      const actor = actors.get(id);

      invariant(!retired.has(id), () => `the actor ${id} is retired`);

      if (actor === undefined) {
        throw new Error(`the actor ${id} is not installed in this host`);
      }

      return current(actor);
    },
    has: (id) => actors.has(id),
    findGrant: (id) => findGrant?.(id)?.subject ?? null,
    isBound: (id, cause) => {
      if (isSystemActorID(id)) {
        return true;
      }

      const grant = findGrant?.(id);

      return (
        actors.has(id) &&
        !retired.has(id) &&
        (grant === null || grant === undefined || isCausedBy(cause, grant.subject))
      );
    },
    isImported: (id) => imported.has(id),
    isRetired: (id) => retired.has(id),
    list: () =>
      [...actors.values()].map((actor) => ({
        actor: current(actor).actor,
        state: retired.has(actor.id) ? 'retired' : 'active',
      })),
  };
}
