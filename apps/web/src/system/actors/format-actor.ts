import { formatSentenceStart } from '../utils/format-sentence-start.ts';

// A part of nixie that acts by itself, such as the round that suggests rules. The installation holds no
// label for one.
const OWN_WORK = 'system/';

// Who did something, in the words the views show: you, an actor by its label, nixie for its own work, or
// unknown.
export function formatActor(
  actorID: string,
  youID: string,
  labels: ReadonlyMap<string, string>,
): string {
  if (actorID === youID) {
    return 'You';
  }

  return labels.get(actorID) ?? (actorID.startsWith(OWN_WORK) ? 'nixie' : 'unknown');
}

// Who asked for a held action, as a question card says it before the time. With no labels loaded, it
// leaves out who.
export function formatAsker(
  actorID: string,
  youID: string,
  labels: ReadonlyMap<string, string> | null,
): string {
  if (actorID === youID) {
    return 'You asked for this';
  }

  if (labels === null) {
    return 'Asked';
  }

  const label = labels.get(actorID);

  if (label !== undefined) {
    return `${formatSentenceStart(label)} asked for this`;
  }

  return actorID.startsWith(OWN_WORK) ? 'nixie asked for this' : 'Asked by an unknown actor';
}
