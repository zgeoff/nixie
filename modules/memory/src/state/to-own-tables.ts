import type { Transaction } from 'kysely';
import type { MemoryOwnTables, MemoryTables } from '../types.ts';

export function toOwnTables(db: Transaction<MemoryTables>): Transaction<MemoryOwnTables> {
  return db;
}
