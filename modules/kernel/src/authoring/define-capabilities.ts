import type { AnyFeature, TableFacts } from '../types.ts';
import { toBroughtReach } from './to-brought-reach.ts';
import type { BroughtReach } from './to-brought-reach.ts';

type Rows = Readonly<Record<string, readonly string[]>>;

type CallerOf<Table extends Rows> = Table[keyof Table][number];

type OperationsFor<Table extends Rows, Caller extends string> = {
  [Name in keyof Table & string]: Caller extends Table[Name][number] ? Name : never;
}[keyof Table & string];

export interface Capabilities<Table extends Rows> extends TableFacts {
  // What one caller may ask for, in the order of the rows, then what it may use of what features
  // bring.
  readonly for: <Caller extends CallerOf<Table>>(
    caller: Caller,
  ) => readonly (OperationsFor<Table, Caller> | BroughtReach)[];

  // The same for a kind of thread, which its feature names. A kind that no row names gets only what
  // features bring to it.
  readonly forKind: (kind: string) => readonly string[];
}

// Who may ask for each operation: one row, with its callers, for each operation installed and no
// other, or it doesn't compile. Each feature's usableBy gives the callers it names what the feature
// brings, since no row can name an operation that isn't there yet.
export function defineCapabilities<Operations extends object>(features: readonly AnyFeature[]) {
  return <const Table extends Readonly<Record<keyof Operations & string, readonly string[]>>>(
    rows: Table & Readonly<Record<Exclude<keyof Table, keyof Operations>, never>>,
  ): Capabilities<Table> => {
    const table: Rows = rows;

    const listNames = (caller: string): readonly string[] =>
      Object.keys(table).filter((name) => table[name]?.includes(caller) === true);

    const listBrought = (caller: string): readonly BroughtReach[] =>
      features.flatMap((feature) =>
        feature.usableBy.includes(caller) ? [toBroughtReach(feature.name)] : [],
      );

    return {
      rows: Object.keys(table),
      callers: [...new Set(Object.values(table).flat())],
      bringers: features.flatMap((feature) =>
        feature.features === null ? [] : [{ name: feature.name, usableBy: feature.usableBy }],
      ),
      for: <Caller extends CallerOf<Table>>(caller: Caller) => [
        ...listNames(caller).filter((name): name is OperationsFor<Table, Caller> => name in table),
        ...listBrought(caller),
      ],
      forKind: (kind) => [...listNames(kind), ...listBrought(kind)],
    };
  };
}
