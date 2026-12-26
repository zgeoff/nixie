import type { OutputOf } from '@heynixie/contract';

export type ActionRecord = OutputOf<'kernel.activity'>['records'][number];
