import type { PartHiding, SecretParts, ValueShape } from '../types.ts';
import { parseFields } from './parse-fields.ts';

export interface HiddenText {
  readonly text: string;
  readonly hide: PartHiding;

  // What its mark calls it, or null for a value whose placement gives no noun.
  readonly noun: string | null;
}

// What the scrub looks for of one kept value: the whole of it, then each text in a value with parts,
// also in one that no fill would type. A text that no part names is hidden as any other text.
export function collectHiddenTexts(
  value: string,
  shape: ValueShape | undefined,
): readonly HiddenText[] {
  const parts = shape?.parts;
  const noun = shape?.noun ?? null;
  const held = parts === undefined ? null : parseFields(value);

  // The whole comes first, because a cut of one part would leave the others beside it.
  return [
    { text: value, hide: 'as-text', noun },
    ...[...(held ?? [])].flatMap(([name, text]) =>
      typeof text === 'string' ? [toHiddenPart(text, name, parts, noun)] : [],
    ),
  ];
}

function toHiddenPart(
  text: string,
  name: string,
  parts: SecretParts | undefined,
  noun: string | null,
): HiddenText {
  const part = parts !== undefined && Object.hasOwn(parts, name) ? parts[name] : undefined;

  return part === undefined
    ? { text, hide: 'as-text', noun }
    : { text, hide: part.hide, noun: noun === null ? null : `${noun} ${name}` };
}
