import type { MigrationResult } from '@heynixie/storage';

export interface MigrateRefusal {
  readonly kind: 'refused';
  readonly reason: 'migrate' | 'newer-store';
  readonly detail: string;
}

export function buildMigrateRefusal(
  refused: Extract<MigrationResult, { kind: 'refused' }>,
): MigrateRefusal {
  return refused.reason === 'database-ahead'
    ? { kind: 'refused', reason: 'newer-store', detail: refused.detail }
    : {
        kind: 'refused',
        reason: 'migrate',
        detail: `${refused.owner} ${refused.reason}: ${refused.detail}`,
      };
}
