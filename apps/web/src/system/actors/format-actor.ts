// Who did something, in the words the views show: you, an actor by its label, or unknown.
export function formatActor(
  actorID: string,
  youID: string,
  labels: ReadonlyMap<string, string>,
): string {
  if (actorID === youID) {
    return 'You';
  }

  return labels.get(actorID) ?? 'unknown';
}

// Who asked for a held action, as a question card says it.
export function formatAsker(
  actorID: string,
  youID: string,
  labels: ReadonlyMap<string, string>,
): string {
  if (actorID === youID) {
    return 'You asked for this';
  }

  const label = labels.get(actorID);

  return label === undefined ? 'Asked by an unknown actor' : `${label} asked for this`;
}
