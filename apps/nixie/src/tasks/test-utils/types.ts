import type { startTaskHost } from './start-task-host.ts';

export type TaskHost = Awaited<ReturnType<typeof startTaskHost>>;
