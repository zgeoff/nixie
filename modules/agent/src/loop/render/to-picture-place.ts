// Where a picture stands in the records: the record that names it, which of its lists, and the place in
// that list. The same picture shown twice has two places.
export function toPicturePlace(eventID: string, list: 'files' | 'pictures', index: number): string {
  return `${eventID}/${list}/${String(index)}`;
}
