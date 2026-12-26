import { renderFenced } from './render-fenced.ts';

// Fences text from outside nixie that a model reads on its own, such as what a program printed or a
// skill a gate hands over. The fence is a fresh random ID.
export function renderOutsideText(text: string, fence: string): string {
  return renderFenced({
    tag: 'tool-result',
    attributes: { source: 'untrusted' },
    text,
    fence,
  });
}
