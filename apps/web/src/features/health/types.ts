import type { OutputOf } from '@heynixie/contract';

export type HealthRead = OutputOf<'health.read'>;

export type ShownPart = HealthRead['parts'][number];

export type ShownBackups = OutputOf<'backups.read'>;

export type ShownProvider = OutputOf<'models.read'>['providers'][number];
