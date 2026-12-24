import type { PolicyFacts } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import { toContactPlace } from '../policy/to-contact-place.ts';
import type { RuledUse } from '../types.ts';
import type { KeptAnswer } from './types.ts';

// What an answer keeps of the action it answers: no free text, and nothing that a rule can't name.
export function collectKeptAction(asked: PolicyFacts, uses: readonly RuledUse[]): KeptAnswer {
  const impact = asked.impact;

  return {
    operation: asked.operation,
    effects: [...asked.effects],
    actor: { id: asked.actor.id, label: asked.actor.label },
    causeTypes: [...new Set(asked.cause.map((ref) => ref.type))],
    change: {
      changesData: impact.changesData,
      undoable: impact.undoable,
      widensAccess: impact.widensAccess,
    },
    destinations: impact.destinations.map((place) => ({ kind: place.kind, id: place.id })),
    contacts:
      impact.contacts === 'any'
        ? 'any'
        : impact.contacts.map((contact) => {
            const place = toContactPlace(contact);

            return {
              kind: place.kind,
              id: place.id,
              ...(place.within === undefined ? {} : { within: place.within }),
            };
          }),
    uses: uses.flatMap((used) => (used.id === null ? [] : [{ type: used.type, id: used.id }])),
    ...(typeof impact.price === 'number' ? { price: impact.price } : {}),
    args: collectPlainArguments(asked),
  };
}

// With no argument marked as free text, any of them may be.
function collectPlainArguments(asked: PolicyFacts): KeptAnswer['args'] {
  const contentArgs = asked.contentArgs;

  if (contentArgs === null || !isRecord(asked.input)) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(asked.input).flatMap(([name, value]) =>
      !contentArgs.includes(name) &&
      (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')
        ? [[name, value]]
        : [],
    ),
  );
}
