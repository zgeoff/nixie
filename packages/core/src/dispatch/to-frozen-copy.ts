// A deep copy that nothing can change, for input the owner approves as it stood when held.
export function toFrozenCopy<T>(value: T): T {
  return freezeDeep(structuredClone(value));
}

function freezeDeep<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const child of Object.values(value)) {
      freezeDeep(child);
    }

    Object.freeze(value);
  }

  return value;
}
