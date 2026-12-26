import { cutShown } from './cut-shown.ts';
import { escapeLinkTags } from './escape-link-tags.ts';

// A short outside text as a result shows it beside links that have IDs.
export function toShown(text: string): string {
  return escapeLinkTags(cutShown(text));
}
