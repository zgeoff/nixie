import type { EventMigration } from '../types.ts';

export interface EventMigrationStep {
  readonly owner: string;
  readonly position: number;
  readonly migration: EventMigration;
}

export interface RecordedEventMigration {
  readonly owner: string;
  readonly position: number;
  readonly name: string;
}
