import type { OutputOf } from '@heynixie/contract';

export type Session = OutputOf<'devices.list'>[number];
