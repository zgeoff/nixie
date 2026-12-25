import type { OutputOf } from '@heynixie/contract';
import { runRead } from '../../system/act/run-read.ts';
import type { NixieClient } from '../../system/types.ts';
import type { ListedMemory } from './types.ts';

const states = ['active', 'retired', 'forgotten'] as const;

export interface MemoryExportFile {
  readonly exportedAtMs: number;
  readonly active: readonly ListedMemory[];
  readonly retired: readonly ListedMemory[];
  readonly forgotten: readonly ListedMemory[];
}

// Everything in memory, with its history, read a page at a time. A signal that stops it, or a page
// that fails, leaves nothing.
export async function readMemoryExport(
  nixie: NixieClient,
  signal: AbortSignal,
): Promise<MemoryExportFile> {
  const read: Record<(typeof states)[number], readonly ListedMemory[]> = {
    active: [],
    retired: [],
    forgotten: [],
  };

  for (const state of states) {
    read[state] = await readState(nixie, state, signal);
  }

  return { exportedAtMs: nixie.now(), ...read };
}

async function readState(
  nixie: NixieClient,
  state: (typeof states)[number],
  signal: AbortSignal,
): Promise<readonly ListedMemory[]> {
  const items: ListedMemory[] = [];
  let after: string | null = null;

  do {
    signal.throwIfAborted();

    const page: OutputOf<'memory.list'> = await runRead(nixie, 'memory.list', {
      state,
      includeHistory: true,
      ...(after === null ? {} : { after }),
    });

    items.push(...page.items);

    after = page.after;
  } while (after !== null);

  signal.throwIfAborted();

  return items;
}
