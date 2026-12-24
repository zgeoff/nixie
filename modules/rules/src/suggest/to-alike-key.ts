import type { RuleBody } from '../types.ts';

// The same text for the rules of two alike actions, whatever order they name things in: the same
// operation, effects, actor, causes, places, contacts, used things and first words of a command. Its
// other arguments and the price it names stay out.
export function toAlikeKey(body: RuleBody): string {
  const destinations = body.impact?.destinations;

  const places =
    destinations === undefined || destinations === 'none'
      ? [destinations ?? 'any']
      : destinations.flatMap((entry) =>
          (entry.in ?? ['*']).map((place) =>
            JSON.stringify([entry.kind, entry.within ?? null, place]),
          ),
        );

  const uses = (body.uses ?? []).flatMap((entry) =>
    (entry.in ?? ['*']).map((thing) => JSON.stringify([entry.type, thing])),
  );

  const commands = (body.checks ?? []).flatMap((check) =>
    check.op === 'first-words' ? [JSON.stringify([check.arg, check.value])] : [],
  );

  return JSON.stringify([
    body.name,
    toSorted(body.effects ?? []),
    toSorted(body.actors ?? []),
    toSorted(body.cause ?? []),
    toSorted(places),
    toSorted(uses),
    toSorted(commands),

    // A rule that names a price covers no action that costs nothing.
    body.impact?.price !== undefined,
  ]);
}

function toSorted(names: readonly string[]): readonly string[] {
  return [...new Set(names)].toSorted();
}
