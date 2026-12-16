// Freezes plain objects and arrays all the way down, so a policy rule cannot change what it judges.
export function freezeDeep<T>(value: T): T {
  if (typeof value !== 'object' || value === null || Object.isFrozen(value)) {
    return value;
  }

  const prototype: unknown = Object.getPrototypeOf(value);

  if (!Array.isArray(value) && prototype !== Object.prototype && prototype !== null) {
    return value;
  }

  Object.freeze(value);

  for (const field of Object.values(value)) {
    freezeDeep(field);
  }

  return value;
}
