const MOST_SHOWN_CHARS = 1000;

// A short outside text as a result shows it when the assistant may write it back: as it came, and cut.
export function cutShown(text: string): string {
  return text.slice(0, MOST_SHOWN_CHARS);
}
