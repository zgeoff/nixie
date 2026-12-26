import type { OutputOf } from '@heynixie/contract';

// One session with its brief and a page of its history.
export type OpenSession = OutputOf<'coding.open'>;

export type SessionEvent = OpenSession['history'][number];

// One stay on the page of a session, from when you open it until you leave.
export interface SessionVisit {
  readonly codingID: string;
  readonly visitID: string;
}

export type ConnectedService = NonNullable<OutputOf<'coding.read-service'>['service']>;
