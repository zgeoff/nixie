// Freezes a value and everything in it, so a test that changes a shared one fails.
export function freezeDeep<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const item of Object.values(value)) {
      freezeDeep(item);
    }

    Object.freeze(value);
  }

  return value;
}
