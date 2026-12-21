import { z } from 'zod';
import type { AnyTrigger, TriggerListing } from '../types.ts';
import type { Offer } from './collect-triggers.ts';

// The listing of each named trigger that an installed feature offers, in the order named.
export function collectTriggerListings(
  names: readonly string[],
  offers: ReadonlyMap<string, Offer>,
): readonly TriggerListing[] {
  return names.flatMap((on) => {
    const offer = offers.get(on);

    return offer === undefined
      ? []
      : [{ on, description: offer.trigger.description, match: buildMatchSchema(offer.trigger) }];
  });
}

// The JSON Schema of a trigger's match, or any value for one that no JSON Schema can show, such as
// two fields that share a schema ID. A match with parts it names can't sit inside another schema,
// whose references would name the outer schema's parts, so it takes any value too.
function buildMatchSchema(trigger: AnyTrigger): Readonly<Record<string, unknown>> {
  try {
    const { $schema: _schema, ...schema } = z.toJSONSchema(trigger.match, {
      io: 'input',
      unrepresentable: 'any',
    });

    return '$defs' in schema ? {} : schema;
  } catch {
    return {};
  }
}
