const payload = Symbol('contribution');

export interface Contribution {
  readonly [payload]: object;
}

export function createSlot<Value>() {
  const key = Symbol('slot');
  const hasValue = (entry: object): entry is Record<typeof key, Value> => Object.hasOwn(entry, key);

  return {
    provide: (value: Value): Contribution => ({ [payload]: Object.freeze({ [key]: value }) }),
    collect: (contributions: readonly Contribution[]): readonly Value[] =>
      contributions
        .map((item) => item[payload])
        .filter((entry) => hasValue(entry))
        .map((entry) => entry[key]),
  };
}
