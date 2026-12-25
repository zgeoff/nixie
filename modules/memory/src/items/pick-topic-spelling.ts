// Two topics that differ only in case are one topic, so a write files a fact under the spelling that a
// fact already has. An exact match comes first, so facts stay together when both spellings are held.
export function pickTopicSpelling(topic: string, existing: readonly string[]): string {
  if (existing.includes(topic)) {
    return topic;
  }

  const folded = topic.toLowerCase();

  return existing.find((candidate) => candidate.toLowerCase() === folded) ?? topic;
}
