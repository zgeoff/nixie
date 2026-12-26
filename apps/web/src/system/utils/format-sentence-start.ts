// Stored words, such as a rule's reason or an actor's label, as the start of a sentence on a page.
// nixie writes its own name in lower case everywhere.
export function formatSentenceStart(text: string): string {
  if (/^nixie\b/u.test(text)) {
    return text;
  }

  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
}
