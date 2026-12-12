import type { MemorySeederDeps } from './memory-seeder-deps';
import { seedForgettingMemoryItem } from './seed-forgetting-memory-item';
import { seedForgottenMemoryItem } from './seed-forgotten-memory-item';
import { seedMemoryItem } from './seed-memory-item';
import { seedMemoryItemWithoutShortID } from './seed-memory-item-without-short-id';
import { seedRetiredMemoryItem } from './seed-retired-memory-item';

export function buildMemorySeeder(deps: MemorySeederDeps) {
  return {
    item: (input?: Parameters<typeof seedMemoryItem>[1]) => seedMemoryItem(deps, input),
    retiredItem: (input?: Parameters<typeof seedRetiredMemoryItem>[1]) =>
      seedRetiredMemoryItem(deps, input),
    forgettingItem: (input?: Parameters<typeof seedForgettingMemoryItem>[1]) =>
      seedForgettingMemoryItem(deps, input),
    forgottenItem: (input?: Parameters<typeof seedForgottenMemoryItem>[1]) =>
      seedForgottenMemoryItem(deps, input),
    itemWithoutShortID: (input?: Parameters<typeof seedMemoryItemWithoutShortID>[1]) =>
      seedMemoryItemWithoutShortID(deps, input),
  };
}
