const payload = Symbol('contribution');

export interface Contribution {
  readonly [payload]: object;
}

export interface Publication<Runtime> {
  readonly slot: symbol;
  readonly provide: (runtime: Runtime) => Contribution;
}

export function createSlot<Value>() {
  const key = Symbol('slot');
  const hasValue = (entry: object): entry is Record<typeof key, Value> => Object.hasOwn(entry, key);
  const provide = (value: Value): Contribution => ({ [payload]: Object.freeze({ [key]: value }) });

  return {
    key,
    provide,
    fromRuntime: <Runtime>(project: (runtime: Runtime) => Value): Publication<Runtime> => ({
      slot: key,
      provide: (runtime) => provide(project(runtime)),
    }),
    collect: (contributions: readonly Contribution[]): readonly Value[] =>
      contributions
        .map((item) => item[payload])
        .filter((entry) => hasValue(entry))
        .map((entry) => entry[key]),
  };
}
