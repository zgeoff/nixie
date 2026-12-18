import type { OperationSource } from '../authoring/changing-operations.ts';
import type { InstalledOperation, InstalledOperations } from '../kernel-parts.ts';
import { buildToolName } from './build-tool-name.ts';
import { isOperation } from './is-operation.ts';
import { isToolName } from './is-tool-name.ts';

// Changing operations as one feature declares them, under the name of their row.
export interface InstalledSource {
  readonly row: string;
  readonly feature: string;
  readonly source: OperationSource;
}

export interface InstalledOperationsPlan {
  // Those that never change while nixie runs. The kernel adds its own before anything asks.
  readonly fixed: ReadonlyMap<string, InstalledOperation>;
  readonly sources: readonly InstalledSource[];

  // First words of names that belong to features, services and the kernel.
  readonly namespaces: ReadonlySet<string>;
}

// Every operation there is now. A changing one is looked up each time, so what changes one commit is
// there for the next.
export function createInstalledOperations(plan: InstalledOperationsPlan): InstalledOperations {
  const findChanging = (name: string): InstalledOperation | undefined => {
    if (!isFreeName(name, plan.namespaces)) {
      return undefined;
    }

    for (const entry of plan.sources) {
      const operation = entry.source.find(name);

      if (operation !== null && isOperation(operation)) {
        return {
          name,
          feature: entry.feature,
          row: entry.row,
          operation,
          effects: operation.effects ?? [toEffect(name)],
          outside: null,
          kernelImpact: null,
          storesResult: true,
        };
      }
    }

    return undefined;
  };

  // A name nixie can't use is left out, because a server chose it and no start can refuse it.
  const listRow = (row: string): readonly string[] =>
    plan.sources
      .filter((entry) => entry.row === row)
      .flatMap((entry) => entry.source.list())
      .filter((name) => {
        const found = findChanging(name);

        return (
          found?.row === row && isToolName(buildToolName(found.name, found.operation.toolName))
        );
      });

  const readAll = (): InstalledOperation[] => [
    ...plan.fixed.values(),
    ...plan.sources.flatMap((entry) =>
      listRow(entry.row).flatMap((name) => findChanging(name) ?? []),
    ),
  ];

  return {
    get: (name) => plan.fixed.get(name) ?? findChanging(name),
    rows: () => [...plan.fixed.keys(), ...plan.sources.map((entry) => entry.row)],
    listRow: (row) => (plan.fixed.has(row) ? [row] : listRow(row)),
    values: readAll,
  };
}

const CHANGING_NAME = /^(?<word>[a-z][a-z0-9]{0,31})\.[A-Za-z0-9._-]{1,128}$/u;

function isFreeName(name: string, namespaces: ReadonlySet<string>): boolean {
  const word = CHANGING_NAME.exec(name)?.groups?.['word'];

  return word !== undefined && !namespaces.has(word);
}

function toEffect(name: string): `${string}.${string}` {
  const dot = name.indexOf('.');

  return `${name.slice(0, dot)}.${name.slice(dot + 1)}`;
}
