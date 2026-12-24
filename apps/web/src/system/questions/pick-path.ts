import { pickField } from '../utils/pick-field.ts';

// What stands at a path inside an action's input, or undefined when nothing does.
export function pickPath(value: unknown, path: readonly (string | number)[]): unknown {
  let found = value;

  for (const step of path) {
    found = pickField(found, String(step));
  }

  return found;
}
