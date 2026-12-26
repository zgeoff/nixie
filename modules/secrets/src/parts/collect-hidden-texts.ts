import type { PartHiding, SecretParts } from '../types.ts';
import { parseParts } from './parse-parts.ts';

export interface HiddenText {
  readonly text: string;
  readonly hide: PartHiding;
}

// What the scrub looks for of one kept value: the whole of it, then each of its parts as the part says.
// The whole comes first, because a cut of one part would leave the others beside it.
export function collectHiddenTexts(
  value: string,
  parts: SecretParts | undefined,
): readonly HiddenText[] {
  const held = parts === undefined ? null : parseParts(value, parts);

  return [
    { text: value, hide: 'as-text' },
    ...[...(held ?? [])].map(([name, text]) => ({ text, hide: parts?.[name]?.hide ?? 'as-text' })),
  ];
}
