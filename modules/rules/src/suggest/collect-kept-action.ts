import type { PolicyFacts } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import { toContactPlace } from '../policy/to-contact-place.ts';
import { pickFirstWords } from '../propose/pick-first-words.ts';
import type { OperationArguments, RuledUse } from '../types.ts';
import type { KeptAnswer } from './types.ts';

// What an answer keeps of the action it answers: no free text, and nothing that a rule can't name.
export function collectKeptAction(
  asked: PolicyFacts,
  uses: readonly RuledUse[],
  pins: OperationArguments['pins'],
): KeptAnswer {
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
    args: collectPlainArguments(asked, pins),
  };
}

// Each argument that a rule can pin, and of a command only the words a rule would hold. With no argument
// marked as free text, any of them may be.
function collectPlainArguments(
  asked: PolicyFacts,
  pins: OperationArguments['pins'],
): KeptAnswer['args'] {
  const contentArgs = asked.contentArgs;

  if (contentArgs === null || !isRecord(asked.input)) {
    return {};
  }

  const kept: [string, string | number | boolean][] = [];

  for (const [name, value] of Object.entries(asked.input)) {
    const pin = Object.hasOwn(pins, name) ? pins[name] : undefined;

    const plain =
      pin === 'first-words' && typeof value === 'string' ? pickFirstWords(value) : value;

    if (
      !contentArgs.includes(name) &&
      pin !== 'any' &&
      (typeof plain === 'string' || typeof plain === 'number' || typeof plain === 'boolean')
    ) {
      kept.push([name, plain]);
    }
  }

  return Object.fromEntries(kept);
}
