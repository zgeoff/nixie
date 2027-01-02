import { escapeLinkTags } from '@heynixie/page-text';
import { cutShown } from './cut-shown.ts';

// A short outside text as a result shows it beside links that have IDs.
export function toShown(text: string): string {
  return escapeLinkTags(cutShown(text));
}
