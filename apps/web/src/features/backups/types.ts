import type { OutputOf } from '@heynixie/contract';

export type BackupsRead = OutputOf<'backups.read'>;

export type BackupsOn = Extract<BackupsRead, { readonly state: 'on' }>;
