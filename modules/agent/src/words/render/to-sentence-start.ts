// A name as it opens a sentence, such as Your human.
export function toSentenceStart(name: string): string {
  return `${name.charAt(0).toUpperCase()}${name.slice(1)}`;
}
