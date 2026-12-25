import type { MatchFields, RuledAction } from '../types.ts';

// Whether the fields that name who acts and for what fit a caller, whatever action it takes.
export function isCallerMatch(
  fields: Pick<MatchFields, 'actors' | 'cause' | 'subjects'>,
  caller: Pick<RuledAction, 'actorID' | 'cause'>,
): boolean {
  return (
    (fields.actors === undefined || fields.actors.includes(caller.actorID)) &&
    (fields.cause === undefined ||
      caller.cause.some((ref) => fields.cause?.includes(ref.type) === true)) &&
    (fields.subjects === undefined ||
      caller.cause.some(
        (ref) =>
          fields.subjects?.some((subject) => subject.type === ref.type && subject.id === ref.id) ===
          true,
      ))
  );
}
