import type { JsonObject, JsonValue } from '@heynixie/kernel';

// The part of a form that a reference names by its place, such as #/$defs/bed, or undefined when it
// names none. # names the whole form. Only what the form itself holds counts.
export function findFormPart(form: JsonObject, ref: string): JsonValue | undefined {
  const [start, ...steps] = ref.split('/');

  if (start !== '#') {
    return undefined;
  }

  let part: JsonValue = form;

  for (const step of steps) {
    const name = decodeStep(step).replaceAll('~1', '/').replaceAll('~0', '~');

    if (typeof part !== 'object' || part === null || !Object.hasOwn(part, name)) {
      return undefined;
    }

    const next: JsonValue | undefined = new Map<string, JsonValue>(Object.entries(part)).get(name);

    if (next === undefined) {
      return undefined;
    }

    part = next;
  }

  return part;
}

function decodeStep(step: string): string {
  try {
    return decodeURIComponent(step);
  } catch {
    return step;
  }
}
