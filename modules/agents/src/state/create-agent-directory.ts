import { UnreadableEventError, parseStored } from '@heynixie/kernel';
import type { MemoryProjection } from '@heynixie/kernel';
import { z } from 'zod';
import {
  AGENT_SUBJECT_TYPE,
  EDITED_KIND,
  RETIRED_KIND,
  UNREADABLE_LABEL,
  WRITTEN_KIND,
} from '../constants.ts';
import { agentBodySchema } from '../schema/agent-body-schema.ts';
import { identityClearSchema } from '../schema/identity-clear-schema.ts';
import type { HeldDirectory, RegisteredActor } from '../types.ts';

interface Held {
  readonly actorID: string;
  readonly isRetired: boolean;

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

    if (clear.isOriginal) {
      return;
    }

    agentIDs.set(clear.actorID, agentID);

    held.set(agentID, {
      actorID: clear.actorID,
      isRetired: false,
      name,
      nameSeq: event.seq,
      nameEventID: event.eventID,
    });
  };

  // A retirement is final, so it holds whatever order it arrives in.
  const applyRetirement = (event: Envelope) => {
    const before = held.get(event.subject.id);

    if (before !== undefined) {
      held.set(event.subject.id, { ...before, isRetired: true });
    }
  };

  const toEntry = (agentID: string, entry: Held): RegisteredActor => ({
    state: entry.isRetired ? 'retired' : 'active',
    actor: { id: entry.actorID, label: entry.name ?? UNREADABLE_LABEL },
    lifetime: { type: AGENT_SUBJECT_TYPE, id: agentID },
  });

  return {
    findActor: (actorID) => {
      const agentID = agentIDs.get(actorID);
      const entry = agentID === undefined ? undefined : held.get(agentID);

      if (agentID === undefined || entry === undefined) {
        return { state: 'missing' };
      }

      const registered = toEntry(agentID, entry);

      return registered.state === 'active'
        ? { state: 'active', actor: registered.actor, lifetime: registered.lifetime }
        : { state: 'retired', actor: registered.actor };
    },
    listActors: () => [...held].map(([agentID, entry]) => toEntry(agentID, entry)),
    projection: {
      name: 'agent-directory',
      kinds: [WRITTEN_KIND, EDITED_KIND, RETIRED_KIND],
      apply: (event) => {
        if (event.kind === RETIRED_KIND) {
          applyRetirement(event);
        } else {
          applyName(event, pickReadableName(event));
        }
      },

      // The replay feeds an erased event here alone, in its place among the others.
      forget: (event) => {
        if (event.kind === RETIRED_KIND) {
          applyRetirement(event);

          return;
        }

        const before = held.get(event.subject.id);

        if (before !== undefined && before.nameEventID === event.eventID) {
          held.set(event.subject.id, { ...before, name: null });
        } else {
          applyName(event, null);
        }
      },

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
