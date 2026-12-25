import type { ThreadsService } from '@heynixie/threads';

export type Message = Awaited<ReturnType<ThreadsService['readRecord']>>[number];
