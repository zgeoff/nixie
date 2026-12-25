import { expect, test } from 'bun:test';
import { collectEndedSessions } from './collect-ended-sessions.ts';

interface Row {
  readonly title: string;
  readonly sessions: readonly { sessionID: string; issuedOn: string | null; createdAtMs: number }[];
  readonly signedOut: string;
  readonly ends: string[];
  readonly mayEnd: string[];
}

test.each<Row>([
  {
    title: 'nothing for a browser that signed in no other',
    sessions: [
      { sessionID: 'desk', issuedOn: null, createdAtMs: 1 },
      { sessionID: 'porch', issuedOn: null, createdAtMs: 2 },
    ],
    signedOut: 'desk',
    ends: [],
    mayEnd: [],
  },
  {
    title: 'each browser signed in from it, and from those',
    sessions: [
      { sessionID: 'desk', issuedOn: null, createdAtMs: 1 },
      { sessionID: 'phone', issuedOn: 'desk', createdAtMs: 2 },
      { sessionID: 'porch', issuedOn: 'phone', createdAtMs: 3 },
      { sessionID: 'shed', issuedOn: null, createdAtMs: 4 },
    ],
    signedOut: 'desk',
    ends: ['phone', 'porch'],
    mayEnd: [],
  },
  {
    title: 'none of the makers above it',
    sessions: [
      { sessionID: 'desk', issuedOn: null, createdAtMs: 1 },
      { sessionID: 'phone', issuedOn: 'desk', createdAtMs: 2 },
    ],
    signedOut: 'phone',
    ends: [],
    mayEnd: [],
  },
  {
    title: 'as a maybe each younger browser whose maker is gone, and those under it',
    sessions: [
      { sessionID: 'attic', issuedOn: 'gone', createdAtMs: 1 },
      { sessionID: 'desk', issuedOn: null, createdAtMs: 2 },
      { sessionID: 'porch', issuedOn: 'gone', createdAtMs: 3 },
      { sessionID: 'shed', issuedOn: 'porch', createdAtMs: 4 },
    ],
    signedOut: 'desk',
    ends: [],
    mayEnd: ['porch', 'shed'],
  },
  {
    title: 'nothing for a browser that left the list',
    sessions: [{ sessionID: 'porch', issuedOn: 'gone', createdAtMs: 3 }],
    signedOut: 'desk',
    ends: [],
    mayEnd: [],
  },
])('it finds $title', (row) => {
  const found = collectEndedSessions(row.sessions, row.signedOut);

  expect({
    ends: found.ends.map((session) => session.sessionID),
    mayEnd: found.mayEnd.map((session) => session.sessionID),
  }).toStrictEqual({ ends: row.ends, mayEnd: row.mayEnd });
});
