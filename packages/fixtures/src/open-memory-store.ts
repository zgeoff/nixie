import type { Store } from '@heynixie/core';
import { memoryStore } from './memory-store.ts';

// An in-memory store, already open.
export async function openMemoryStore(): Promise<Store> {
  const store = memoryStore();

  await store.open();

  return store;
}
