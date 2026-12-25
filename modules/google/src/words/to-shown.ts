import { escapeLinkTags } from './escape-link-tags.ts';

const MOST_SHOWN_CHARS = 1000;

// A short outside text as a result shows it.
export function toShown(text: string): string {
  return escapeLinkTags(text.slice(0, MOST_SHOWN_CHARS));
}
