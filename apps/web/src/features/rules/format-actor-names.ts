// A rule names an actor by its ID, which says nothing to you, so each known ID reads as the actor's name.
// An ID stands alone in its code marks, so a value that only holds one stays as it is.
export function formatActorNames(words: string, labels: ReadonlyMap<string, string>): string {
  return [...labels].reduce(
    (text, [actorID, label]) => text.replaceAll(`\`${actorID}\``, () => `\`${label}\``),
    words,
  );
}
