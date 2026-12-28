import type { OutputOf } from '@heynixie/contract';

type BackupsRead = OutputOf<'backups.read'>;

export type BackupsOn = Extract<BackupsRead, { readonly state: 'on' }>;
