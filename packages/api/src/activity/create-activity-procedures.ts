import type { Actor, EventEnvelope } from '@heynixie/core';
import { apiImplementer } from '../api-implementer.ts';
import { pickActorRole } from '../pick-actor-role.ts';
import { requireOwner } from '../require-owner.ts';
import type { APIPorts } from '../types.ts';

const DEFAULT_LIMIT = 100;

export function createActivityProcedures(ports: APIPorts) {
  return {
    // What happened, in log order, with no words: the kind, the time, who and which record. An
    // event that names an operation or an outcome in the clear shows them, so a held, denied or
    // failed call shows, and so does an allowed call the loop ran.
    list: apiImplementer.activity.list.handler((options) => {
      const input = options.input;
      const context = options.context;
      const errors = options.errors;

      requireOwner(context, errors);

      const afterSeq = input.afterSeq ?? 0;
      const events = ports.history({ afterSeq, limit: input.limit ?? DEFAULT_LIMIT });
      const actors = ports.actors();

      return {
        entries: events.map((event) => toEntry(event, actors)),
        nextAfterSeq: events.at(-1)?.seq ?? afterSeq,
      };
    }),
  };
}

function toEntry(event: EventEnvelope, actors: readonly Actor[]) {
  return {
    seq: event.seq,
    atMs: event.atMs,
    kind: event.kind,
    actor: pickActorRole(event.actorID, actors),
    subject: { type: event.subject.type, id: event.subject.id },
    origin: event.origin,
    erased: event.payload.kind === 'erased',
    operation: findOpenText(event, 'operation'),
    outcome: findOpenText(event, 'outcome'),
  };
}

// An event keeps only structure in the clear, never words: such as the operation's name and how the
// call ended.
function findOpenText(event: EventEnvelope, field: string): string | null {
  const value = event.open?.[field];

  return typeof value === 'string' ? value : null;
}
