// Whether an item with the held topic belongs to the topic or to a sub-topic of it, in any case.
export function isUnderTopic(held: string, topic: string): boolean {
  const folded = held.toLowerCase();
  const wanted = topic.toLowerCase();

  return folded === wanted || folded.startsWith(`${wanted}/`);
}
