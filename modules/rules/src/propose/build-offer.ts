import type { PolicyFacts } from '@heynixie/kernel';
import { toContactPlace } from '../policy/to-contact-place.ts';
import type { OperationArguments, RuledUse } from '../types.ts';
import { buildAlwaysAllowRule } from './build-always-allow-rule.ts';
import type { AlwaysAllowProposal } from './build-always-allow-rule.ts';

// The rule that allows this action from now on and nothing wider, or why there is none.
export function buildOffer(
  asked: Omit<PolicyFacts, 'contentArgs'>,
  uses: readonly RuledUse[],
  taken: OperationArguments,
): AlwaysAllowProposal {
  const impact = asked.impact;

  return buildAlwaysAllowRule({
    operation: asked.operation,
    effects: asked.effects,
    actorID: asked.actor.id,
    input: asked.input,
    contentArgs: taken.contentArgs === null ? 'unmarked' : new Set(taken.contentArgs),
    pins: taken.pins,
    argumentNames: taken.argumentNames,
    isNamedAlone: taken.isNamedAlone,
    destinations: impact.destinations,
    contacts:
      impact.contacts === 'any' ? 'any' : impact.contacts.map((contact) => toContactPlace(contact)),
    uses,
    ...(impact.price === undefined ? {} : { price: impact.price }),
  });
}
