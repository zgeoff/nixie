import type { OutputOf } from '@heynixie/contract';

export type Recalled = OutputOf<'memory.recall'>;

export type MemoryItem = Recalled['items'][number];

export type MemoryChange = 'pin' | 'unpin' | 'retire' | 'restore' | 'forget';

export type MemoryNotice = OutputOf<'memory.notices'>['notices'][number];
