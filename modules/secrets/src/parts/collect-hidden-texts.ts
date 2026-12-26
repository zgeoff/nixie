import type { PartHiding, SecretParts } from '../types.ts';
import { parseFields } from './parse-fields.ts';

export interface HiddenText {
  readonly text: string;
  readonly hide: PartHiding;
}

// What the scrub looks for of one kept value: the whole of it, then each text in a value with parts,
// also in one that no fill would type. A text that no part names is hidden as any other text.
export function collectHiddenTexts(
  value: string,
  parts: SecretParts | undefined,
): readonly HiddenText[] {
  const held = parts === undefined ? null : parseFields(value);

  // The whole comes first, because a cut of one part would leave the others beside it.
  return [
    { text: value, hide: 'as-text' },
    ...[...(held ?? [])].flatMap(([name, text]) =>
      typeof text === 'string' ? [{ text, hide: findHiding(parts, name) }] : [],
    ),
  ];
}

function findHiding(parts: SecretParts | undefined, name: string): PartHiding {
  const part = parts !== undefined && Object.hasOwn(parts, name) ? parts[name] : undefined;

  return part?.hide ?? 'as-text';
}
