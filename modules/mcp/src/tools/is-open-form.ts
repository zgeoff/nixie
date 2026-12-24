import type { JsonObject } from '@heynixie/kernel';

// Whether a tool's form says that a call may hold arguments that it doesn't name. JSON Schema lets a form
// that says nothing of them take any, which few servers mean.
export function isOpenForm(form: JsonObject): boolean {
  const others = form['additionalProperties'];

  return others !== undefined && others !== false;
}
