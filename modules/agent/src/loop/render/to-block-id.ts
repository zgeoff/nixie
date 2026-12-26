// A record's element ID, from its event ID: random, so text written before the element cannot guess
// it, and the same on every request, so a rebuilt request keeps its prompt cache.
export function toBlockID(eventID: string): string {
  return eventID.replaceAll('-', '').slice(0, 12);
}
