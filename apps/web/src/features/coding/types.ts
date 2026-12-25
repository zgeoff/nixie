import type { OutputOf } from '@heynixie/contract';

// One session with its brief and a page of its history.
export type OpenSession = OutputOf<'coding.open'>;

export type SessionEvent = OpenSession['history'][number];

export type ConnectedService = NonNullable<OutputOf<'coding.read-service'>['service']>;
