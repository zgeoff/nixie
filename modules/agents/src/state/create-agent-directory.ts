import { UnreadableEventError, parseStored } from '@heynixie/kernel';
import type { MemoryProjection } from '@heynixie/kernel';
import { z } from 'zod';
import {
  EDITED_KIND,
  LIFETIME_SUBJECT_TYPE,
  RESTORED_KIND,
  RETIRED_KIND,
  UNREADABLE_LABEL,
  WRITTEN_KIND,
} from '../constants.ts';
import { agentBodySchema } from '../schema/agent-body-schema.ts';
import { identityClearSchema, replacedLifetimeSchema } from '../schema/identity-clear-schema.ts';
import type { HeldDirectory, RegisteredActor } from '../types.ts';

interface Held {
  readonly actorID: string;
  readonly lifetimeID: string;

  // the event that gave the lifetime
  readonly lifetimeSeq: number;
  readonly isRetired: boolean;

  // the event that last registered, retired or restored the agent
  readonly stateSeq: number;

  // Only a forget erases an agent's words, and no restore follows it.
  readonly isForgotten: boolean;

  // null once the words that hold it are erased or can't be read
  readonly name: string | null;

  // the event that gave the name
  readonly nameSeq: number;
  readonly nameEventID: string;
}

type Envelope = Parameters<MemoryProjection['forget']>[0];

export function createAgentDirectory(): HeldDirectory {
  // by agent ID, without the original agent, whose actor is installed
  const held = new Map<string, Held>();

  // by actor ID
  const agentIDs = new Map<string, string>();

  const applyName = (event: Envelope, name: string | null) => {
    const agentID = event.subject.id;
    const before = held.get(agentID);

    if (before !== undefined) {
      if (event.seq > before.nameSeq) {
        held.set(agentID, { ...before, name, nameSeq: event.seq, nameEventID: event.eventID });
      }

      return;
    }

    if (event.kind !== WRITTEN_KIND) {
      return;
    }

    const clear = parseStored(event.kind, identityClearSchema, event.clear);

    if (clear.isOriginal || clear.lifetimeID === null) {
      return;
    }

    agentIDs.set(clear.actorID, agentID);

    held.set(agentID, {
      actorID: clear.actorID,
      lifetimeID: clear.lifetimeID,
      lifetimeSeq: event.seq,
      isRetired: false,
      stateSeq: event.seq,
      isForgotten: false,
      name,
      nameSeq: event.seq,
      nameEventID: event.eventID,
    });
  };

  // A retirement or a restore, of which the newer holds whatever order they arrive in.
  const applyState = (event: Envelope) => {
    const before = held.get(event.subject.id);

    if (before !== undefined && event.seq > before.stateSeq) {
      const isRetired = event.kind === RETIRED_KIND;

      held.set(event.subject.id, { ...before, isRetired, stateSeq: event.seq });
    }
  };

  const applyLifetime = (event: Envelope) => {
    const clear = parseStored(event.kind, replacedLifetimeSchema, event.clear);
    const before = held.get(event.subject.id);

    if (clear.lifetimeID !== undefined && before !== undefined && event.seq > before.lifetimeSeq) {
      held.set(event.subject.id, {
        ...before,
        lifetimeID: clear.lifetimeID,
        lifetimeSeq: event.seq,
      });
    }
  };

  const applyForget = (event: Envelope) => {
    if (event.kind === RETIRED_KIND || event.kind === RESTORED_KIND) {
      applyState(event);
    } else {
      const before = held.get(event.subject.id);

      if (before !== undefined && before.nameEventID === event.eventID) {
        held.set(event.subject.id, { ...before, name: null });
      } else {
        applyName(event, null);
      }
    }

    if (event.kind === EDITED_KIND || event.kind === RESTORED_KIND) {
      applyLifetime(event);
    }

    const after = held.get(event.subject.id);

    if (after !== undefined) {
      held.set(event.subject.id, { ...after, isForgotten: true });
    }
  };

  const toEntry = (entry: Held): RegisteredActor => ({
    state: entry.isRetired || entry.isForgotten ? 'retired' : 'active',
    actor: { id: entry.actorID, label: entry.name ?? UNREADABLE_LABEL },
    lifetime: { type: LIFETIME_SUBJECT_TYPE, id: entry.lifetimeID },
  });

  return {
    findActor: (actorID) => {
      const agentID = agentIDs.get(actorID);
      const entry = agentID === undefined ? undefined : held.get(agentID);

      if (entry === undefined) {
        return { state: 'missing' };
      }

      const registered = toEntry(entry);

      return registered.state === 'active'
        ? { state: 'active', actor: registered.actor, lifetime: registered.lifetime }
        : { state: 'retired', actor: registered.actor };
    },
    listActors: () => [...held.values()].map((entry) => toEntry(entry)),
    projection: {
      name: 'agent-directory',
      kinds: [WRITTEN_KIND, EDITED_KIND, RETIRED_KIND, RESTORED_KIND],
      apply: (event) => {
        if (event.kind === RETIRED_KIND || event.kind === RESTORED_KIND) {
          applyState(event);
        } else {
          applyName(event, pickReadableName(event));
        }

        if (event.kind === EDITED_KIND || event.kind === RESTORED_KIND) {
          applyLifetime(event);
        }
      },

      // The replay feeds an erased event here alone, in its place among the others.
      forget: applyForget,

      clear: () => {
        held.clear();
        agentIDs.clear();
      },
    },
  };
}

type ProjectedEvent = Parameters<MemoryProjection['apply']>[0];

const storedVersionSchema = z.object({ body: agentBodySchema });

function pickReadableName(event: ProjectedEvent): string | null {
  try {
    return parseStored(event.kind, storedVersionSchema, event.data).body.name;
  } catch (error) {
    if (error instanceof UnreadableEventError) {
      return null;
    }

    throw error;
  }
}
