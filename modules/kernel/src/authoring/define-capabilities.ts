import type { CONNECTED } from './connected.ts';

type Rows = Readonly<Record<string, readonly string[]>>;

type CallerOf<Table extends Rows> = Table[keyof Table][number];

type OperationsFor<Table extends Rows, Caller extends string> = {
  [Name in keyof Table & string]: Caller extends Table[Name][number] ? Name : never;
}[keyof Table & string];

export interface Capabilities<Table extends Rows> {
  // Every operation the table has, which startHost compares with what is installed.
  readonly rows: readonly string[];

  // What one caller may ask for, in the order of the rows.
  readonly for: <Caller extends CallerOf<Table>>(
    caller: Caller,
  ) => readonly OperationsFor<Table, Caller>[];

  // The same for a kind of thread, which its feature names. No row may name it, and threads then
  // refuses to start.
  readonly forKind: (kind: string) => readonly string[];
}

// Who may ask for each operation: one row for every operation the distribution installs, and its
// callers. A missing row, or a row for an operation that isn't installed, doesn't compile. The one row
// that names no operation is connected.*, for whatever a connected feature can do.
export function defineCapabilities<Operations extends object>() {
  return <const Table extends Readonly<Record<keyof Operations & string, readonly string[]>>>(
    rows: Table &
      Readonly<Record<Exclude<keyof Table, keyof Operations | typeof CONNECTED>, never>>,
  ): Capabilities<Table> => {
    const table: Rows = rows;

    const listFor = (caller: string): readonly string[] =>
      Object.keys(table).filter((name) => table[name]?.includes(caller) === true);

    return {
      rows: Object.keys(table),
      for: <Caller extends CallerOf<Table>>(caller: Caller) =>
        listFor(caller).filter((name): name is OperationsFor<Table, Caller> => name in table),
      forKind: listFor,
    };
  };
}
