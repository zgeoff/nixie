// Freezes plain objects and arrays all the way down, so a policy rule cannot change what it judges.
// It goes on through an object that is already frozen, which can still hold a mutable one.
export function freezeDeep<T>(value: T): T {
  freezeEach(value, new WeakSet());

  return value;
}

function freezeEach(value: unknown, seen: WeakSet<object>): void {
  if (typeof value !== 'object' || value === null || seen.has(value)) {
    return;
  }

  const prototype: unknown = Object.getPrototypeOf(value);

  if (!Array.isArray(value) && prototype !== Object.prototype && prototype !== null) {
    return;
  }

  seen.add(value);
  Object.freeze(value);

  for (const field of Object.values(value)) {
    freezeEach(field, seen);
  }
}
