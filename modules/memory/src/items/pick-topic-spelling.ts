// Two topics that differ only in case are one topic, so a write takes the spelling that a fact
// already has. An exact match comes first, so facts stay together when both spellings are held. A
// topic that no fact has yet takes the spelling of its first part, so a rule on Health/* covers it.
export function pickTopicSpelling(topic: string, existing: readonly string[]): string {
  const whole = findSpelling(topic, existing);

  if (whole !== undefined) {
    return whole;
  }

  const first = pickFirstPart(topic);

  const held = findSpelling(
    first,
    existing.map((candidate) => pickFirstPart(candidate)),
  );

  return held === undefined ? topic : held + topic.slice(first.length);
}

function findSpelling(text: string, existing: readonly string[]): string | undefined {
  if (existing.includes(text)) {
    return text;
  }

  const folded = text.toLowerCase();

  return existing.find((candidate) => candidate.toLowerCase() === folded);
}

function pickFirstPart(topic: string): string {
  const slash = topic.indexOf('/');

  return slash === -1 ? topic : topic.slice(0, slash);
}
