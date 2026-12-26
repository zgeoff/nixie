import { pickField } from '../utils/pick-field.ts';
import type { FieldChange } from './collect-edits.ts';

// The action's input as it would run with the edits. An edit of a place that the input doesn't have
// changes nothing.
export function applyEdits(input: unknown, edits: readonly FieldChange[]): unknown {
  return edits.reduce<unknown>((edited, edit) => applyAtPath(edited, edit.path, edit.value), input);
}

function applyAtPath(held: unknown, path: readonly (string | number)[], value: unknown): unknown {
  const [step, ...rest] = path;

  if (step === undefined) {
    return value;
  }

  if (Array.isArray(held)) {
    return held.map((item: unknown, index) =>
      index === step ? applyAtPath(item, rest, value) : item,
    );
  }

  return typeof held === 'object' && held !== null
    ? { ...held, [step]: applyAtPath(pickField(held, String(step)), rest, value) }
    : held;
}
