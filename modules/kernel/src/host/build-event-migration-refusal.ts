import type { EventMigrationRefusal } from '../core-tier/types.ts';
import type { MigrateRefusal } from './build-migrate-refusal.ts';

export function buildEventMigrationRefusal(refused: EventMigrationRefusal): MigrateRefusal {
  return {
    kind: 'refused',
    reason: refused.reason === 'newer' ? 'newer-store' : 'migrate',
    detail: refused.detail,
  };
}
