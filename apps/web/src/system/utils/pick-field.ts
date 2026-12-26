// One field of a value the contract types loosely, such as an action's refusal; undefined when the
// value is no object. The shared helper package's root export loads Node modules, which the browser
// build can't, so the web keeps this one check of its own.
export function pickField(value: unknown, key: string): unknown {
  if (typeof value !== 'object' || value === null || !(key in value)) {
    return undefined;
  }

  const field: unknown = Reflect.get(value, key);

  return field;
}
