const payload = Symbol('contribution');

export interface Contribution {
  readonly [payload]: object;
}

export interface Slot {
  readonly key: symbol;
  readonly name: string;
  readonly single: boolean;
}

export interface Offer<Runtime> {
  readonly slot: Slot;
  readonly project: (runtime: Runtime) => Contribution;
}

export function createSlot<Value>(name = 'slot', single = false) {
  const key = Symbol(name);
  const slot = { key, name, single };
  const hasValue = (entry: object): entry is Record<typeof key, Value> => Object.hasOwn(entry, key);
  const provide = (value: Value): Contribution => ({ [payload]: Object.freeze({ [key]: value }) });

  const collect = (contributions: readonly Contribution[]): readonly Value[] =>
    contributions
      .map((item) => item[payload])
      .filter((entry) => hasValue(entry))
      .map((entry) => entry[key]);

  return {
    ...slot,
    provide,
    collect,
    from: <Runtime>(select: (runtime: Runtime) => Value): Offer<Runtime> => ({
      slot,
      project: (runtime) => provide(select(runtime)),
    }),
  };
}
