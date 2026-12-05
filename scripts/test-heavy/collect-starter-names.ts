import { basename } from 'node:path';
import { collectHeavyReasons, seedStarterNames } from './collect-heavy-reasons.ts';

export interface HelperFile {
  readonly path: string;
  readonly source: string;
}

// Names the helpers that start a server, spawn a process, run Docker or drive a browser. A helper's
// main export takes its file's name, so `start-stub-model.ts` gives `startStubModel`. A helper that
// calls a starter is a starter, so the scan repeats until no file joins.
export function collectStarterNames(helpers: readonly HelperFile[]): readonly string[] {
  const starters = new Set<string>(seedStarterNames);

  let found = true;

  while (found) {
    found = false;

    for (const helper of helpers) {
      const name = toExportName(helper.path);

      if (
        name !== 'index' &&
        !starters.has(name) &&
        collectHeavyReasons(helper.source, [...starters]).length > 0
      ) {
        starters.add(name);

        found = true;
      }
    }
  }

  return [...starters];
}

function toExportName(path: string): string {
  return basename(path)
    .replace(/\.tsx?$/u, '')
    .replaceAll(/-(?<letter>\w)/gu, (_match, letter: string) => letter.toUpperCase());
}
