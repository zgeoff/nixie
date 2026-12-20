import type { SubjectRef } from '../core-tier/types.ts';
import type { InstalledOperation } from '../kernel-parts.ts';

export interface Touched {
  readonly reads: readonly SubjectRef[];
  readonly writes: readonly SubjectRef[];
}

// A source must be a subject the action read or appended to, so a forget can follow it back. A kernel
// read whose result the log doesn't keep names what its rows came from, so whoever copies them
// can follow those sources too.
export function collectSources(
  installed: Pick<InstalledOperation, 'operation' | 'storesResult'>,
  output: unknown,
  touched: Touched,
): readonly SubjectRef[] {
  const operation = installed.operation;
  const all = collectTouched(touched);

  const seen = new Set(all.map((subject) => `${subject.type}/${subject.id}`));

  if (operation.sources === undefined) {
    return all;
  }

  const named = operation.sources(output, all);
  const stray = named.find((subject) => !seen.has(`${subject.type}/${subject.id}`));

  if (stray !== undefined && installed.storesResult) {
    throw new Error(`a source the action neither read nor wrote: ${stray.type} ${stray.id}`);
  }

  // Once each. A read of activity names the sources of earlier reads of activity, so a repeat would
  // double them on each read.
  return collectTouched({ reads: named, writes: [] });
}

// Every subject read or written, once each.
export function collectTouched(touched: Touched): readonly SubjectRef[] {
  const seen = new Map<string, SubjectRef>();

  for (const subject of [...touched.reads, ...touched.writes]) {
    seen.set(`${subject.type}/${subject.id}`, { type: subject.type, id: subject.id });
  }

  return [...seen.values()];
}
