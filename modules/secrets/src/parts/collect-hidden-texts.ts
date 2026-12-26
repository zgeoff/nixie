import { isRecord } from '@zgeoff/std';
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
  const held = parts === undefined ? null : parseFields(value, 'scrub');

  // The whole comes first, because a cut of one part would leave the others beside it.
  return [
    { text: value, hide: 'as-text', noun },
    ...[...(held ?? [])].flatMap(([name, field]) => {
      if (typeof field === 'string') {
        return [toHiddenPart(field, name, parts, noun)];
      }

      if (typeof field === 'number' && parts !== undefined && Object.hasOwn(parts, name)) {
        return [toHiddenPart(String(field), name, parts, noun)];
      }

      return collectNestedTexts(field, noun);
    }),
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

// Walk malformed parts without recursing through a deeply nested value. No nested text is exempt.
function collectNestedTexts(field: unknown, noun: string | null): HiddenText[] {
  const texts: HiddenText[] = [];
  const pending = [field];

  while (pending.length > 0) {
    const item = pending.pop();

    if (typeof item === 'string') {
      texts.push({ text: item, hide: 'as-text', noun });
    } else if (typeof item === 'number') {
      texts.push({ text: String(item), hide: 'as-lone-digits', noun });
    } else if (isRecord(item) || Array.isArray(item)) {
      for (const child of Object.values<unknown>(item).toReversed()) {
        pending.push(child);
      }
    }
  }

  return texts;
}
