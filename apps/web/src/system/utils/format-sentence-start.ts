// Stored words, such as a rule's reason or an actor's label, as the start of a sentence on a page.
export function formatSentenceStart(text: string): string {
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
}
