import { renderFenced } from './render-fenced.ts';

// Fences text that a model wrote, such as a reminder's note, so it never passes for nixie's own words
// or the user's. The fence is a fresh random ID.
export function renderModelText(text: string, fence: string): string {
  return renderFenced({ tag: 'model-text', attributes: {}, text, fence });
}
