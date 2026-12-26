// A derived attachment is sealed under its source event's data key, bound to the event, its kind,
// the attachment's name and the producer that derived it, so a row moved to another event or name,
// or read as another producer's output, fails to open.
export function buildDerivedSealContext(
  eventID: string,
  kind: string,
  name: string,
  producer: string,
): string[] {
  return ['derived', eventID, kind, name, producer];
}
