import type { OutputOf } from '@heynixie/contract';

export type Recalled = OutputOf<'memory.recall'>;

export type MemoryItem = Recalled['items'][number];

export type MemoryNotice = OutputOf<'memory.notices'>['notices'][number];
