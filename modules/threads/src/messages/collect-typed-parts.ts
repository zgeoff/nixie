import type { Text } from './types.ts';

// The stretches of a text that its sender typed: all that lies between the spans they pasted or dropped
// in, which run in order and never overlap.
export function collectTypedParts(said: Text): readonly string[] {
  const spans = said.pasted ?? [];

  const parts = [
    ...spans.map((span, index) => said.text.slice(spans[index - 1]?.end ?? 0, span.start)),
    said.text.slice(spans.at(-1)?.end ?? 0),
  ];

  return parts.filter((part) => part !== '');
}
