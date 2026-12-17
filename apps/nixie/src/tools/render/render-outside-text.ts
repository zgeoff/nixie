import { renderFenced } from './render-fenced.ts';

// Fences text from outside nixie that a feature shows the model outside a tool result, such as a
// skill the gate hands over, the way the surface fences a tool result's outside text.
export function renderOutsideText(text: string): string {
  return renderFenced({
    tag: 'tool-result',
    attributes: { source: 'untrusted' },
    text,
    fence: crypto.randomUUID().replaceAll('-', '').slice(0, 12),
  });
}
