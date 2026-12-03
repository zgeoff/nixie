export function buildUnknownSentence(shortID: string): string {
  return `No reminder has the ID ${shortID}. Call reminder.list to see the IDs.`;
}
