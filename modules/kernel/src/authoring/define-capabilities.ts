import type { AnyFeature, TableFacts } from '../types.ts';
import { toBroughtReach } from './to-brought-reach.ts';
import type { BroughtReach } from './to-brought-reach.ts';

type Rows = Readonly<Record<string, readonly string[]>>;

type CallerOf<Table extends Rows> = Table[keyof Table][number];

type OperationsFor<Table extends Rows, Caller extends string> = {
  [Name in keyof Table & string]: Caller extends Table[Name][number] ? Name : never;
}[keyof Table & string];

export interface Capabilities<Table extends Rows> extends TableFacts {
  readonly callers: readonly string[];
  readonly bringers: readonly string[];

  // Every operation the table has, which startHost compares with what is installed.
  readonly rows: readonly string[];

  // What one caller may ask for, in the order of the rows, then what it may use of brought features.
  readonly for: <Caller extends CallerOf<Table>>(
    caller: Caller,
  ) => readonly (OperationsFor<Table, Caller> | BroughtReach)[];

  // The same for a kind of thread, which its feature names. No row may name it, and threads then
  // refuses to start.
  readonly forKind: (kind: string) => readonly string[];
}

// Who may ask for each operation: one row for every operation the distribution installs, and its
// callers. A missing row, or a row for an operation that isn't installed, doesn't compile. features: those
// whose own brought features say who may use them, since no row can name what isn't there yet.
export function defineCapabilities<Operations extends object>(
  features: readonly AnyFeature[] = [],
) {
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
      bringers: features.flatMap((feature) => (feature.features === null ? [] : [feature.name])),
      for: <Caller extends CallerOf<Table>>(caller: Caller) => [
        ...listNames(caller).filter((name): name is OperationsFor<Table, Caller> => name in table),
        ...listBrought(caller),
      ],
      forKind: (kind) => [...listNames(kind), ...listBrought(kind)],
    };
  };
}
